import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  ShieldOff,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/shared'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useAuthSession } from '@/features/auth'
import { ApiClientError } from '@/lib/api-client'
import {
  createIntegrationClient,
  createIntegrationRecipient,
  dispatchIntegrationReport,
  fetchIntegrationClients,
  fetchIntegrationDeliveries,
  fetchIntegrationRecipients,
  revokeIntegrationClient,
  toggleIntegrationRecipient,
  type IntegrationClient,
  type IntegrationDeliveryLog,
  type IntegrationRecipient,
} from '../api/integrations'

type Tab = 'clients' | 'distribution' | 'exports'

export function IntegrationsPage() {
  const { refreshSession } = useAuthSession()
  const [tab, setTab] = useState<Tab>('clients')
  const [reloadTick, setReloadTick] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [oneTimeToken, setOneTimeToken] = useState<string | null>(null)
  const [copiedToken, setCopiedToken] = useState(false)
  const [confirmRevokeTarget, setConfirmRevokeTarget] =
    useState<IntegrationClient | null>(null)

  const [clients, setClients] = useState<IntegrationClient[]>([])
  const [recipients, setRecipients] = useState<IntegrationRecipient[]>([])
  const [deliveries, setDeliveries] = useState<IntegrationDeliveryLog[]>([])

  const [clientName, setClientName] = useState('')
  const [clientGroup, setClientGroup] = useState<'ALL' | 'PUTRA' | 'PUTRI'>(
    'ALL',
  )

  const [recName, setRecName] = useState('')
  const [recChannel, setRecChannel] = useState<'WHATSAPP' | 'TELEGRAM'>(
    'WHATSAPP',
  )
  const [recDest, setRecDest] = useState('')
  const [recGroup, setRecGroup] = useState<'ALL' | 'PUTRA' | 'PUTRI'>('ALL')

  const reload = useCallback(() => {
    setLoading(true)
    setError(null)
    setReloadTick((n) => n + 1)
  }, [])

  useEffect(() => {
    if (tab === 'exports') return
    const controller = new AbortController()
    let active = true
    const run = async () => {
      try {
        if (tab === 'clients') {
          const list = await fetchIntegrationClients(controller.signal)
          if (active) setClients(list)
        } else {
          const [recs, delivs] = await Promise.all([
            fetchIntegrationRecipients(controller.signal),
            fetchIntegrationDeliveries(controller.signal),
          ])
          if (active) {
            setRecipients(recs)
            setDeliveries(delivs)
          }
        }
        if (active) setError(null)
      } catch (err) {
        if (
          !active ||
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === 'AbortError')
        ) {
          return
        }
        if (err instanceof ApiClientError) {
          if (err.status === 401) {
            void refreshSession()
            return
          }
          setError(`${err.message} (${err.code})`)
        } else {
          setError('Gagal memuat data integrasi.')
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    void run()
    return () => {
      active = false
      controller.abort()
    }
  }, [tab, reloadTick, refreshSession])

  const handleCreateClient = async () => {
    if (!clientName.trim() || busy) return
    setBusy(true)
    setError(null)
    setNotice(null)
    setOneTimeToken(null)
    try {
      const groupScopes: ('PUTRA' | 'PUTRI')[] =
        clientGroup === 'ALL' ? ['PUTRA', 'PUTRI'] : [clientGroup]
      const res = await createIntegrationClient({
        name: clientName.trim(),
        groupScopes,
        scopes: [
          'students:read',
          'attendance:read',
          'progress:read',
          'permits:read',
        ],
      })
      setClientName('')
      setOneTimeToken(res.token)
      setNotice(
        `API Client "${res.client.name}" dibuat. Simpan token di bawah sekarang karena tidak akan ditampilkan lagi.`,
      )
      reload()
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? `${err.message} (${err.code})`
          : 'Gagal membuat API Client.',
      )
    } finally {
      setBusy(false)
    }
  }

  const handleRevokeClient = async (id: string) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await revokeIntegrationClient(id)
      setNotice('API Client berhasil dicabut.')
      reload()
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? `${err.message} (${err.code})`
          : 'Gagal mencabut API Client.',
      )
    } finally {
      setBusy(false)
    }
  }

  const handleCreateRecipient = async () => {
    if (!recName.trim() || !recDest.trim() || busy) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await createIntegrationRecipient({
        name: recName.trim(),
        channel: recChannel,
        destination: recDest.trim(),
        groupScope: recGroup,
      })
      setRecName('')
      setRecDest('')
      setNotice('Penerima laporan ditambahkan.')
      reload()
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? `${err.message} (${err.code})`
          : 'Gagal menambahkan penerima.',
      )
    } finally {
      setBusy(false)
    }
  }

  const handleToggleRecipient = async (id: string, nextActive: boolean) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await toggleIntegrationRecipient(id, nextActive)
      reload()
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? `${err.message} (${err.code})`
          : 'Gagal mengubah status penerima.',
      )
    } finally {
      setBusy(false)
    }
  }

  const handleDispatch = async (
    reportType: 'DAILY_ATTENDANCE' | 'MONTHLY_ACADEMIC',
  ) => {
    if (busy) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const res = await dispatchIntegrationReport({ reportType })
      setNotice(
        `Simulasi (${res.mode}) laporan ${res.reportType} selesai untuk ${res.dispatchedCount} penerima aktif.`,
      )
      reload()
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? `${err.message} (${err.code})`
          : 'Gagal menjalankan simulasi pengiriman.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            INTEGRASI &amp; DISTRIBUSI
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Integrasi Eksternal &amp; Distribusi Laporan
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Kelola Bearer Token API konsumen eksternal, distribusi laporan
            Telegram/WhatsApp (default aman DRY_RUN), dan ekspor CSV akademik.
          </p>
        </div>

        <div className="flex flex-wrap gap-2" role="tablist">
          <Button
            type="button"
            role="tab"
            aria-selected={tab === 'clients'}
            size="sm"
            variant={tab === 'clients' ? 'default' : 'outline'}
            onClick={() => {
              setLoading(true)
              setTab('clients')
            }}
          >
            <KeyRound aria-hidden="true" size={14} />
            API Client
          </Button>
          <Button
            type="button"
            role="tab"
            aria-selected={tab === 'distribution'}
            size="sm"
            variant={tab === 'distribution' ? 'default' : 'outline'}
            onClick={() => {
              setLoading(true)
              setTab('distribution')
            }}
          >
            <Send aria-hidden="true" size={14} />
            Distribusi Laporan
          </Button>
          <Button
            type="button"
            role="tab"
            aria-selected={tab === 'exports'}
            size="sm"
            variant={tab === 'exports' ? 'default' : 'outline'}
            onClick={() => {
              setLoading(false)
              setTab('exports')
            }}
          >
            <FileSpreadsheet aria-hidden="true" size={14} />
            Ekspor CSV
          </Button>
        </div>
      </div>

      {error && (
        <Alert
          variant="destructive"
          className="border-destructive/30 bg-destructive/5"
        >
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Gagal Memproses Permintaan</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {notice && (
        <Alert className="border-emerald-500/40 bg-emerald-500/5 text-foreground">
          <CheckCircle2 aria-hidden="true" className="text-emerald-600" />
          <AlertTitle>Berhasil</AlertTitle>
          <AlertDescription className="space-y-2">
            <p>{notice}</p>
            {oneTimeToken && (
              <div className="flex flex-wrap items-center gap-2">
                <p className="flex-1 rounded bg-muted px-2 py-1 font-mono text-xs break-all">
                  {oneTimeToken}
                </p>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    void navigator.clipboard
                      ?.writeText(oneTimeToken)
                      .then(() => {
                        setCopiedToken(true)
                        toast.success('Token API disalin ke clipboard')
                        window.setTimeout(() => setCopiedToken(false), 2000)
                      })
                  }}
                >
                  {copiedToken ? (
                    <Check aria-hidden="true" className="size-3.5" />
                  ) : (
                    <Copy aria-hidden="true" className="size-3.5" />
                  )}
                  {copiedToken ? 'Disalin' : 'Salin Token'}
                </Button>
              </div>
            )}
          </AlertDescription>
        </Alert>
      )}

      {tab === 'clients' && (
        <Card>
          <CardHeader className="border-b border-border/70">
            <div>
              <CardTitle className="text-base">
                API Client Konsumen Eksternal
              </CardTitle>
              <CardDescription>
                Endpoint: <code>/api/v1/integrations/students/by-nis/:nis</code>{' '}
                dan{' '}
                <code>/api/v1/integrations/students/by-member-id/:id</code>{' '}
                (keluhan UKS tidak pernah dikirim).
              </CardDescription>
            </div>
            <CardAction>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={loading}
                onClick={reload}
              >
                <RefreshCw
                  aria-hidden="true"
                  size={14}
                  className={loading ? 'animate-spin' : undefined}
                />
                Muat Ulang
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="space-y-4 pt-4">
            <div className="grid gap-3 rounded-xl border border-border/70 bg-muted/15 p-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="int-client-name" className="text-xs">
                  Nama Aplikasi Konsumen
                </Label>
                <Input
                  id="int-client-name"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="Contoh: Aplikasi Mobile Wali"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="int-client-group" className="text-xs">
                  Cakupan Kelompok
                </Label>
                <Select
                  value={clientGroup}
                  onValueChange={(v) =>
                    setClientGroup((v as 'ALL' | 'PUTRA' | 'PUTRI') || 'ALL')
                  }
                >
                  <SelectTrigger id="int-client-group" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">PUTRA &amp; PUTRI</SelectItem>
                    <SelectItem value="PUTRA">PUTRA saja</SelectItem>
                    <SelectItem value="PUTRI">PUTRI saja</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-end">
                <Button
                  type="button"
                  size="sm"
                  disabled={busy || !clientName.trim()}
                  onClick={() => void handleCreateClient()}
                >
                  <Plus aria-hidden="true" size={14} />
                  Buat Token API
                </Button>
              </div>
            </div>

            {loading ? (
              <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
                <Loader2
                  aria-hidden="true"
                  size={16}
                  className="animate-spin"
                />
                Memuat daftar API Client…
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Nama</TableHead>
                      <TableHead>Prefix Token</TableHead>
                      <TableHead>Kelompok</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Aksi</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {clients.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={5}
                          className="py-6 text-center text-xs text-muted-foreground"
                        >
                          Belum ada API Client terdaftar.
                        </TableCell>
                      </TableRow>
                    ) : (
                      clients.map((c) => (
                        <TableRow key={c.id}>
                          <TableCell className="text-xs font-medium">
                            {c.name}
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            {c.tokenPrefix}…
                          </TableCell>
                          <TableCell className="text-xs">
                            {c.groupScopes.join(', ')}
                          </TableCell>
                          <TableCell>
                            {c.enabled ? (
                              <Badge
                                variant="outline"
                                className="border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200"
                              >
                                Aktif
                              </Badge>
                            ) : (
                              <Badge variant="outline">Dicabut</Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            {c.enabled && (
                              <Button
                                type="button"
                                size="xs"
                                variant="destructive"
                                disabled={busy}
                                onClick={() => setConfirmRevokeTarget(c)}
                              >
                                <ShieldOff aria-hidden="true" size={12} />
                                Cabut
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {tab === 'distribution' && (
        <div className="space-y-4">
          <Card>
            <CardHeader className="border-b border-border/70">
              <div>
                <CardTitle className="text-base">
                  Penerima Distribusi Laporan (Mode DRY_RUN Aman)
                </CardTitle>
                <CardDescription>
                  Nomor/ID tujuan disamarkan pada tampilan. Pengiriman berjalan
                  dalam mode simulasi (DRY_RUN) hingga gateway eksternal
                  diaktifkan.
                </CardDescription>
              </div>
              <CardAction className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={() => void handleDispatch('DAILY_ATTENDANCE')}
                >
                  <Send aria-hidden="true" size={14} />
                  Simulasi Kirim Harian
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void handleDispatch('MONTHLY_ACADEMIC')}
                >
                  Simulasi Kirim Bulanan
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent className="space-y-4 pt-4">
              <div className="grid gap-3 rounded-xl border border-border/70 bg-muted/15 p-3 sm:grid-cols-5">
                <div className="space-y-1">
                  <Label htmlFor="rec-name" className="text-xs">
                    Nama Penerima
                  </Label>
                  <Input
                    id="rec-name"
                    value={recName}
                    onChange={(e) => setRecName(e.target.value)}
                    placeholder="Contoh: Koordinator Putra"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="rec-channel" className="text-xs">
                    Kanal
                  </Label>
                  <Select
                    value={recChannel}
                    onValueChange={(v) =>
                      setRecChannel((v as 'WHATSAPP' | 'TELEGRAM') || 'WHATSAPP')
                    }
                  >
                    <SelectTrigger id="rec-channel" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="WHATSAPP">WhatsApp</SelectItem>
                      <SelectItem value="TELEGRAM">Telegram</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="rec-dest" className="text-xs">
                    Nomor WA / Chat ID
                  </Label>
                  <Input
                    id="rec-dest"
                    value={recDest}
                    onChange={(e) => setRecDest(e.target.value)}
                    placeholder="62812… atau chat ID"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="rec-group" className="text-xs">
                    Kelompok
                  </Label>
                  <Select
                    value={recGroup}
                    onValueChange={(v) =>
                      setRecGroup((v as 'ALL' | 'PUTRA' | 'PUTRI') || 'ALL')
                    }
                  >
                    <SelectTrigger id="rec-group" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="ALL">Semua</SelectItem>
                      <SelectItem value="PUTRA">PUTRA</SelectItem>
                      <SelectItem value="PUTRI">PUTRI</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex items-end">
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy || !recName.trim() || !recDest.trim()}
                    onClick={() => void handleCreateRecipient()}
                  >
                    <Plus aria-hidden="true" size={14} />
                    Tambah
                  </Button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Nama</TableHead>
                      <TableHead>Kanal</TableHead>
                      <TableHead>Tujuan</TableHead>
                      <TableHead>Kelompok</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Aksi</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {recipients.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={6}
                          className="py-6 text-center text-xs text-muted-foreground"
                        >
                          Belum ada penerima distribusi terdaftar.
                        </TableCell>
                      </TableRow>
                    ) : (
                      recipients.map((r) => (
                        <TableRow key={r.id}>
                          <TableCell className="text-xs font-medium">
                            {r.name}
                          </TableCell>
                          <TableCell className="text-xs">{r.channel}</TableCell>
                          <TableCell className="font-mono text-xs">
                            {r.maskedDestination}
                          </TableCell>
                          <TableCell className="text-xs">
                            {r.groupScope}
                          </TableCell>
                          <TableCell>
                            <Badge variant={r.active ? 'default' : 'outline'}>
                              {r.active ? 'Aktif' : 'Nonaktif'}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              disabled={busy}
                              onClick={() =>
                                void handleToggleRecipient(r.id, !r.active)
                              }
                            >
                              {r.active ? 'Nonaktifkan' : 'Aktifkan'}
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b border-border/70">
              <CardTitle className="text-base">
                Riwayat Distribusi Laporan
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-4">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Penerima</TableHead>
                      <TableHead>Laporan</TableHead>
                      <TableHead>Mode / Status</TableHead>
                      <TableHead>Ringkasan</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {deliveries.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={4}
                          className="py-6 text-center text-xs text-muted-foreground"
                        >
                          Belum ada riwayat pengiriman laporan.
                        </TableCell>
                      </TableRow>
                    ) : (
                      deliveries.map((d) => (
                        <TableRow key={d.id}>
                          <TableCell className="text-xs font-medium">
                            {d.recipientName} ({d.channel})
                          </TableCell>
                          <TableCell className="text-xs">
                            {d.reportType}
                          </TableCell>
                          <TableCell className="text-xs">
                            <Badge variant="outline">
                              {d.mode} · {d.status}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {d.summary}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'exports' && (
        <Card>
          <CardHeader className="border-b border-border/70">
            <CardTitle className="text-base">Ekspor CSV Akademik</CardTitle>
            <CardDescription>
              Seluruh ekspor terproteksi sesi, cakupan asrama, sanitasi formula
              CSV, dan tercatat di audit.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3 pt-4">
            <a
              href="/api/v1/exports/students.csv"
              download
              className={buttonVariants({ size: 'sm' })}
            >
              <Download aria-hidden="true" size={14} />
              Unduh CSV Santri Aktif
            </a>
            <a
              href="/api/v1/exports/classes.csv"
              download
              className={buttonVariants({ size: 'sm', variant: 'outline' })}
            >
              <Download aria-hidden="true" size={14} />
              Unduh CSV Kelas Aktif
            </a>
          </CardContent>
        </Card>
      )}

      <ConfirmDialog
        open={Boolean(confirmRevokeTarget)}
        onOpenChange={(open) => {
          if (!open && !busy) setConfirmRevokeTarget(null)
        }}
        title="Cabut API Client?"
        description={
          confirmRevokeTarget
            ? `Token milik "${confirmRevokeTarget.name}" (${confirmRevokeTarget.tokenPrefix}…) akan langsung dinonaktifkan dan tidak dapat mengakses API integrasi lagi.`
            : ''
        }
        confirmLabel="Ya, Cabut Token"
        variant="destructive"
        isPending={busy}
        onConfirm={async () => {
          if (!confirmRevokeTarget) return
          await handleRevokeClient(confirmRevokeTarget.id)
          toast.success('API Client dicabut', {
            description: confirmRevokeTarget.name,
          })
          setConfirmRevokeTarget(null)
        }}
      />
    </div>
  )
}
