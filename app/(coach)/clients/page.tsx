import Link from "next/link";
import { requireCoach, canInvite } from "@/lib/authz";
import { getClientRoster } from "@/lib/queries";
import { prisma } from "@/lib/db";
import { createInviteAction } from "@/lib/actions/practice";
import { formatNumber } from "@/lib/format";
import { nowUtc } from "@/lib/time";
import { fa } from "@/lib/i18n/fa";
import { ActionForm, SubmitButton } from "@/components/form";
import {
  Badge,
  Card,
  DataList,
  DataRow,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
} from "@/components/ui";

export default async function ClientsPage() {
  const user = await requireCoach();
  const [clients, pendingInvites] = await Promise.all([
    getClientRoster(),
    canInvite(user)
      ? prisma.invite.findMany({
          where: { acceptedAt: null, expiresAt: { gt: nowUtc() } },
          orderBy: { createdAt: "desc" },
        })
      : Promise.resolve([]),
  ]);

  return (
    <>
      <PageHeader title={fa.nav.clients} subtitle="مراجعان بین همه کوچ‌های مرکز مشترک هستند" />

      {canInvite(user) ? (
        <Card className="mb-8">
          <h2 className="mb-4 font-medium">دعوت عضو جدید</h2>
          <ActionForm action={createInviteAction} className="grid gap-4 sm:grid-cols-[1fr_auto_auto] sm:items-end">
            <Field label={fa.common.email}>
              <Input name="email" type="email" required dir="ltr" className="ltr" placeholder="person@example.com" />
            </Field>
            <Field label="نقش">
              <Select name="role" defaultValue="CLIENT">
                <option value="CLIENT">{fa.roles.CLIENT}</option>
                <option value="COACH">{fa.roles.COACH}</option>
              </Select>
            </Field>
            <SubmitButton>ارسال دعوت</SubmitButton>
          </ActionForm>

          {pendingInvites.length > 0 ? (
            <div className="mt-5 border-t border-border pt-4">
              <p className="mb-2 text-sm text-text-muted">دعوت‌های در انتظار</p>
              <ul className="space-y-1 text-sm">
                {pendingInvites.map((invite) => (
                  <li key={invite.id} className="flex items-center gap-2">
                    <span className="ltr">{invite.email}</span>
                    <Badge>{fa.roles[invite.role]}</Badge>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </Card>
      ) : null}

      {clients.length === 0 ? (
        <EmptyState
          title="هنوز مراجعی ثبت نشده است"
          description="با دعوت‌نامه، مراجع جدید به مرکز اضافه کنید."
        />
      ) : (
        <DataList>
          {clients.map((client) => (
            <DataRow key={client.id}>
              <div className="min-w-0">
                <Link href={`/clients/${client.id}`} className="font-medium hover:text-accent">
                  {client.user.name ?? client.user.email}
                </Link>
                <p className="text-sm text-text-muted">
                  <span className="ltr">{client.user.email}</span>
                  {client.primaryCoach?.name ? ` — کوچ اصلی: ${client.primaryCoach.name}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-2 text-sm text-text-muted">
                <Badge>{formatNumber(client._count.sessions)} جلسه</Badge>
                <Badge>{formatNumber(client._count.goals)} هدف</Badge>
              </div>
            </DataRow>
          ))}
        </DataList>
      )}
    </>
  );
}
