import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  getStudentLeadershipHistory,
  type StudentLeadershipHistoryItem,
} from '../api/leadership'

interface Props {
  studentId: string
}

export function StudentLeadershipHistoryPanel({ studentId }: Props) {
  const [items, setItems] = useState<StudentLeadershipHistoryItem[]>([])
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const data = await getStudentLeadershipHistory(
          studentId,
          controller.signal,
        )
        if (controller.signal.aborted) return
        setItems(data)
        setStatus('ready')
      } catch {
        if (controller.signal.aborted) return
        setStatus('error')
      }
    }
    void load()
    return () => {
      controller.abort()
    }
  }, [studentId])

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Riwayat Kepengurusan</CardTitle>
        <CardDescription>
          Jabatan ketua dan anggota kepengurusan santri lintas periode.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {status === 'loading' ? (
          <p className="text-sm text-muted-foreground">
            Memuat riwayat kepengurusan...
          </p>
        ) : status === 'error' ? (
          <p className="text-sm text-muted-foreground">
            Riwayat kepengurusan tidak tersedia atau di luar hak akses.
          </p>
        ) : items.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Belum ada catatan kepengurusan untuk santri ini.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Periode</TableHead>
                <TableHead>Bidang Kepengurusan</TableHead>
                <TableHead>Jabatan</TableHead>
                <TableHead>Catatan</TableHead>
                <TableHead>Sumber</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell className="font-medium">{item.termName}</TableCell>
                  <TableCell>{item.groupName}</TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        item.role === 'CHAIRMAN' ? 'default' : 'secondary'
                      }
                    >
                      {item.role === 'CHAIRMAN' ? 'Ketua' : 'Anggota'}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {item.notes ?? '-'}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">
                      {item.source === 'LEGACY'
                        ? 'Migrasi Legacy'
                        : 'Operasional'}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}
