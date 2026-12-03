"use client";

import { useMemo, useState } from "react";
import { useDonations } from "@/context/DonationsContext";
import { useAuth } from "@/context/AuthContext";
import { errorMessage } from "@/hooks/useAdminAction";
import {
  AdminPageHeader, AdminFilters, FilterSelect, AdminStat,
  AdminTable, TR, TD, Badge, AdminModal,
  FormField, FormInput, Btn, SectionDivider,
  ConfirmDialog, ModalToasts, useModalToasts,
} from "@/components/admin/AdminUI";
import type { Donation } from "@/lib/models/donation";

/* Where the club looks after the money people have given it.
 *
 * Donations settled through PayPal arrive here already complete: the
 * capture endpoint verifies the amount with PayPal and marks them
 * successful, so there is nothing to confirm by hand and this screen
 * deliberately does not offer to. What does need a person is everything
 * paid another way — a Zelle transfer or a cheque that only the treasurer
 * can see has arrived — and saying thank you afterwards.
 */

const STATUSES = ["all", "pending", "successful", "failed", "refunded"] as const;

const CAUSE_LABELS: Record<string, string> = {
  general: "Where needed most",
  education: "Scholarships and schools",
  healthcare: "Medical mission",
  environmental: "Adopt-a-Highway",
  "youth-empowerment": "Young people",
  "civic-education": "Civic education",
  infrastructure: "Infrastructure",
};

const money = (n: number) =>
  `$${n.toLocaleString("en-US", { minimumFractionDigits: n % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;

const shortDate = (iso?: string) =>
  iso
    ? new Date(iso).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" })
    : "—";

const titleCase = (v?: string) => (v ? v.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : "—");

/** A donor's name as it may be shown: anonymity is honoured here too. */
const donorName = (d: Donation) => (d.isAnonymous ? "Anonymous" : d.donorName);

export default function AdminDonationsPage() {
  const { donations, isLoading, markSuccessful, markFailed, acknowledge, remove } = useDonations();
  const { currentUser } = useAuth();

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [causeFilter, setCauseFilter] = useState<string>("all");
  const [selected, setSelected] = useState<Donation | null>(null);
  const [reference, setReference] = useState("");
  const [pending, setPending] = useState<"received" | "failed" | "delete" | null>(null);
  const [busy, setBusy] = useState(false);
  const { toasts, show, dismiss, clear } = useModalToasts();

  const causes = useMemo(
    () => [...new Set(donations.map((d) => d.cause))].sort(),
    [donations],
  );

  const filtered = useMemo(() => {
    let list = donations;
    if (statusFilter !== "all") list = list.filter((d) => d.status === statusFilter);
    if (causeFilter !== "all") list = list.filter((d) => d.cause === causeFilter);
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (d) =>
          d.referenceNumber.toLowerCase().includes(q) ||
          d.donorName.toLowerCase().includes(q) ||
          d.donorEmail.toLowerCase().includes(q) ||
          (d.paypalCaptureId ?? "").toLowerCase().includes(q),
      );
    }
    return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [donations, search, statusFilter, causeFilter]);

  /* Totals describe the whole book, not the current filter: an
     administrator narrowing to "pending" still wants to know what the
     club has actually raised. */
  const stats = useMemo(() => {
    const successful = donations.filter((d) => d.status === "successful");
    const thisYear = String(new Date().getFullYear());
    return {
      raised: successful.reduce((sum, d) => sum + d.amount, 0),
      raisedThisYear: successful
        .filter((d) => d.createdAt.startsWith(thisYear))
        .reduce((sum, d) => sum + d.amount, 0),
      awaiting: donations.filter((d) => d.status === "pending").length,
      unthanked: successful.filter((d) => !d.acknowledgedAt && !d.isAnonymous).length,
    };
  }, [donations]);

  function openModal(donation: Donation) {
    setSelected(donation);
    setReference(donation.paymentReference ?? "");
    setPending(null);
    clear();
  }

  function closeModal() {
    setSelected(null);
    setPending(null);
    clear();
  }

  async function run(what: "received" | "failed" | "delete") {
    if (!selected) return;
    setBusy(true);
    try {
      if (what === "received") {
        const updated = await markSuccessful(selected.id, reference.trim());
        if (updated) setSelected(updated);
        show("success", `${donorName(selected)}'s ${money(selected.amount)} is recorded as received.`);
      } else if (what === "failed") {
        const updated = await markFailed(selected.id);
        if (updated) setSelected(updated);
        show("success", "Marked as failed.");
      } else {
        await remove(selected.id);
        closeModal();
        return;
      }
      setPending(null);
    } catch (caught) {
      setPending(null);
      show("error", errorMessage(caught), "That did not work");
    } finally {
      setBusy(false);
    }
  }

  async function thank() {
    if (!selected) return;
    const by = currentUser ? `${currentUser.firstName} ${currentUser.lastName}` : "Admin";
    setBusy(true);
    try {
      const updated = await acknowledge(selected.id, by);
      if (updated) setSelected(updated);
      show("success", "Noted as thanked.");
    } catch (caught) {
      show("error", errorMessage(caught), "Could not record the thanks");
    } finally {
      setBusy(false);
    }
  }

  /* PayPal settles itself. Offering to mark one of those received by hand
     would be a way to record money nobody has checked. */
  const settledByPayPal = Boolean(selected?.paypalCaptureId);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Donations"
        count={filtered.length}
        subtitle="Gifts to the club, and what still needs a person."
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <AdminStat label="Raised, all time" value={money(stats.raised)} color="green" />
        <AdminStat label={`Raised in ${new Date().getFullYear()}`} value={money(stats.raisedThisYear)} color="blue" />
        <AdminStat
          label="Awaiting confirmation"
          value={stats.awaiting}
          sub={stats.awaiting ? "Paid another way, or never finished" : "Nothing outstanding"}
          color="yellow"
        />
        <AdminStat
          label="Not yet thanked"
          value={stats.unthanked}
          sub="Successful gifts with a named donor"
          color="purple"
        />
      </div>

      <AdminFilters
        search={search}
        onSearchChange={setSearch}
        filters={
          <>
            <FilterSelect
              value={statusFilter}
              onChange={setStatusFilter}
              options={STATUSES.map((s) => ({
                value: s,
                label: s === "all" ? "All statuses" : titleCase(s),
              }))}
            />
            <FilterSelect
              value={causeFilter}
              onChange={setCauseFilter}
              options={[
                { value: "all", label: "All causes" },
                ...causes.map((c) => ({ value: c, label: CAUSE_LABELS[c] ?? titleCase(c) })),
              ]}
            />
          </>
        }
      />

      <AdminTable
        headers={["Reference", "Donor", "Amount", "Towards", "Paid by", "Status", "Date"]}
        empty={isLoading ? "Loading donations…" : "No donations match your search."}
      >
        {filtered.map((d) => (
          <TR key={d.id} onClick={() => openModal(d)}>
            <TD className="whitespace-nowrap font-mono text-xs text-neutral-950">{d.referenceNumber}</TD>
            <TD className="text-neutral-950">
              {donorName(d)}
              {d.type !== "one-time" && (
                <span className="ml-2 text-xs text-neutral-600">{titleCase(d.type)}</span>
              )}
            </TD>
            <TD className="whitespace-nowrap text-neutral-950">{money(d.amount)}</TD>
            <TD>{CAUSE_LABELS[d.cause] ?? titleCase(d.cause)}</TD>
            <TD>{titleCase(d.paymentMethod)}</TD>
            <TD><Badge value={d.status} /></TD>
            <TD className="whitespace-nowrap">{shortDate(d.createdAt)}</TD>
          </TR>
        ))}
      </AdminTable>

      {selected && (
        <AdminModal
          title={`${donorName(selected)} · ${money(selected.amount)}`}
          open={!!selected}
          onClose={closeModal}
          notice={<ModalToasts toasts={toasts} onDismiss={dismiss} />}
        >
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3 text-sm">
              {[
                { label: "Reference", value: selected.referenceNumber },
                { label: "Amount", value: money(selected.amount) },
                { label: "Towards", value: CAUSE_LABELS[selected.cause] ?? titleCase(selected.cause) },
                { label: "Kind", value: selected.type === "one-time" ? "One-off" : titleCase(selected.type) },
                { label: "Email", value: selected.isAnonymous ? "Withheld" : selected.donorEmail || "—" },
                { label: "Phone", value: selected.isAnonymous ? "Withheld" : selected.donorPhone || "—" },
                { label: "Paid by", value: titleCase(selected.paymentMethod) },
                { label: "Given", value: shortDate(selected.createdAt) },
              ].map((f) => (
                <div key={f.label}>
                  <p className="mb-1 text-[11px] font-normal uppercase tracking-[0.14em] text-neutral-900">{f.label}</p>
                  <p className="leading-6 text-neutral-900">{f.value}</p>
                </div>
              ))}
              <div>
                <p className="mb-1 text-[11px] font-normal uppercase tracking-[0.14em] text-neutral-900">Status</p>
                <Badge value={selected.status} />
              </div>
            </div>

            {selected.isAnonymous && (
              <p className="rounded-xl bg-neutral-50 px-4 py-3 text-xs leading-6 text-neutral-700">
                This donor asked to remain anonymous. Their name and contact details are held on the
                record but are not shown here or anywhere the gift is listed.
              </p>
            )}

            {selected.message?.trim() && (
              <>
                <SectionDivider label="Their message" />
                <p className="text-sm italic leading-7 text-neutral-800">{selected.message}</p>
              </>
            )}

            {(selected.paypalCaptureId || selected.paymentReference || selected.zelleRef) && (
              <>
                <SectionDivider label="Payment trail" />
                <div className="space-y-1 font-mono text-xs leading-6 text-neutral-700">
                  {selected.paypalCaptureId && <p>PayPal capture · {selected.paypalCaptureId}</p>}
                  {selected.paypalOrderId && <p>PayPal order · {selected.paypalOrderId}</p>}
                  {selected.zelleRef && <p>Zelle · {selected.zelleRef}</p>}
                  {selected.paymentReference && !selected.paypalCaptureId && (
                    <p>Reference · {selected.paymentReference}</p>
                  )}
                </div>
              </>
            )}

            <SectionDivider label="What needs doing" />

            {selected.status === "pending" && (
              settledByPayPal ? (
                <p className="rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm leading-6 text-neutral-800">
                  This one went through PayPal, which records itself once the money is captured.
                  Nothing to confirm by hand.
                </p>
              ) : (
                <div className="space-y-3">
                  <p className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
                    Nobody has confirmed this money arrived. Mark it received only once you can see it
                    in the club account.
                  </p>
                  <FormField label="Bank or transfer reference">
                    <FormInput
                      value={reference}
                      onChange={(e: React.ChangeEvent<HTMLInputElement>) => setReference(e.target.value)}
                      placeholder="What it shows up as on the statement"
                    />
                  </FormField>
                  <div className="flex flex-wrap gap-2">
                    <Btn size="sm" variant="success" disabled={busy} onClick={() => setPending("received")}>
                      Mark received
                    </Btn>
                    <Btn size="sm" variant="secondary" disabled={busy} onClick={() => setPending("failed")}>
                      Mark failed
                    </Btn>
                  </div>
                </div>
              )
            )}

            {selected.status === "successful" && (
              <div className="space-y-3">
                {selected.acknowledgedAt ? (
                  <p className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm leading-6 text-green-900">
                    Thanked on {shortDate(selected.acknowledgedAt)}
                    {selected.acknowledgedBy ? ` by ${selected.acknowledgedBy}` : ""}.
                  </p>
                ) : selected.isAnonymous ? (
                  <p className="rounded-xl bg-neutral-50 px-4 py-3 text-sm leading-6 text-neutral-800">
                    An anonymous gift. There is nobody to write to.
                  </p>
                ) : (
                  <>
                    <p className="text-sm leading-6 text-neutral-800">
                      Once somebody has written to {donorName(selected)}, record it here so two people
                      do not thank them twice.
                    </p>
                    <Btn size="sm" variant="primary" disabled={busy} onClick={thank}>
                      {busy ? "Saving…" : "Mark as thanked"}
                    </Btn>
                  </>
                )}
              </div>
            )}

            {(selected.status === "failed" || selected.status === "refunded") && (
              <p className="rounded-xl bg-neutral-50 px-4 py-3 text-sm leading-6 text-neutral-800">
                Nothing outstanding on this one.
              </p>
            )}

            <SectionDivider label="Remove" />
            <div className="flex items-center justify-between gap-4">
              <p className="text-xs leading-6 text-neutral-700">
                Deleting takes the gift out of the club&apos;s totals for good.
              </p>
              <Btn size="sm" variant="danger" disabled={busy} onClick={() => setPending("delete")}>
                Delete
              </Btn>
            </div>
          </div>
        </AdminModal>
      )}

      {selected && pending === "received" && (
        <ConfirmDialog
          open
          title="Mark this as received?"
          message={`${money(selected.amount)} from ${donorName(selected)} will count towards the club's totals, and a receipt goes to the donor.`}
          detail="Only do this once the money is visible in the club account."
          confirmLabel="Mark received"
          tone="primary"
          busy={busy}
          onConfirm={() => void run("received")}
          onCancel={() => setPending(null)}
        />
      )}

      {selected && pending === "failed" && (
        <ConfirmDialog
          open
          title="Mark this as failed?"
          message={`${donorName(selected)}'s ${money(selected.amount)} will be recorded as never having arrived.`}
          confirmLabel="Mark failed"
          tone="warning"
          busy={busy}
          onConfirm={() => void run("failed")}
          onCancel={() => setPending(null)}
        />
      )}

      {selected && pending === "delete" && (
        <ConfirmDialog
          open
          title="Delete this donation?"
          message={`${selected.referenceNumber} — ${money(selected.amount)} from ${donorName(selected)}.`}
          detail="This cannot be undone, and the money disappears from every total the club reports."
          confirmLabel="Delete"
          tone="danger"
          busy={busy}
          onConfirm={() => void run("delete")}
          onCancel={() => setPending(null)}
        />
      )}
    </div>
  );
}
