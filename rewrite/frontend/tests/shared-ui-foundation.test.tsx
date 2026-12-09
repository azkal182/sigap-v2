import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AsyncCombobox,
  ConfirmDialog,
  PageHeader,
  PaginationBar,
} from '@/components/shared'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Shared UI foundation components (Stage 1)', () => {
  it('renders PageHeader with breadcrumbs, back link, and actions', () => {
    render(
      <MemoryRouter>
        <PageHeader
          eyebrow="AKADEMIK"
          title="Detail Santri"
          description="Ringkasan profil dan riwayat."
          backTo="/students"
          backLabel="Kembali ke Santri"
          breadcrumbs={[
            { label: 'Santri', to: '/students' },
            { label: 'Ahmad Fauzi' },
          ]}
          actions={<button type="button">Aksi</button>}
        />
      </MemoryRouter>,
    )

    expect(screen.getByText('AKADEMIK')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Detail Santri' })).toBeTruthy()
    expect(
      screen.getByRole('link', { name: /Kembali ke Santri/i }),
    ).toBeTruthy()
    expect(screen.getByRole('navigation', { name: /breadcrumb/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Aksi' })).toBeTruthy()
  })

  it('triggers onConfirm in ConfirmDialog', async () => {
    const user = userEvent.setup()
    const onConfirm = vi.fn()
    const onOpenChange = vi.fn()

    render(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="Konfirmasi Hapus"
        description="Data ini akan dihapus permanen."
        confirmLabel="Ya, Hapus"
        variant="destructive"
        onConfirm={onConfirm}
      />,
    )

    expect(screen.getByText('Konfirmasi Hapus')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Ya, Hapus' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('loads and selects an option in AsyncCombobox', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    const loadOptions = vi.fn().mockResolvedValue([
      {
        value: 'student-1',
        label: 'Ahmad Fauzi',
        description: 'NIS 2026001 · Kelas 1A',
      },
    ])

    render(
      <AsyncCombobox
        value=""
        onSelect={onSelect}
        loadOptions={loadOptions}
        debounceMs={10}
        placeholder="Cari nama atau NIS santri..."
      />,
    )

    const input = screen.getByRole('combobox')
    await user.type(input, 'Ahmad')

    const option = await screen.findByRole('option', { name: /Ahmad Fauzi/i })
    await user.click(option)

    expect(loadOptions).toHaveBeenCalledWith('Ahmad')
    expect(onSelect).toHaveBeenCalledWith({
      value: 'student-1',
      label: 'Ahmad Fauzi',
      description: 'NIS 2026001 · Kelas 1A',
    })
  })

  it('navigates pages in PaginationBar', async () => {
    const user = userEvent.setup()
    const onPageChange = vi.fn()

    render(
      <PaginationBar
        page={2}
        totalPages={5}
        total={95}
        itemLabel="santri"
        onPageChange={onPageChange}
      />,
    )

    await user.click(screen.getByRole('button', { name: /Sebelumnya/i }))
    expect(onPageChange).toHaveBeenCalledWith(1)

    await user.click(screen.getByRole('button', { name: /Berikutnya/i }))
    expect(onPageChange).toHaveBeenCalledWith(3)
  })
})
