import { useEffect, useState } from 'react'
import { CheckCircle2, Loader2, Search, Send } from 'lucide-react'
import { ApiClientError } from '@/lib/api-client'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  getPublicActiveSurvey,
  lookupPublicSurveyStudent,
  parseTemplate,
  submitPublicSurveyResponse,
  type PublicActiveSurvey,
  type PublicSurveyStudentLookup,
} from '../api/surveys'

export function PublicSurveyPage() {
  const [period, setPeriod] = useState<PublicActiveSurvey | null>(null)
  const [loading, setLoading] = useState(true)
  const [nis, setNis] = useState('')
  const [student, setStudent] = useState<PublicSurveyStudentLookup | null>(null)
  const [answers, setAnswers] = useState<Record<string, unknown>>({})
  const [error, setError] = useState<string | null>(null)
  const [searching, setSearching] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const active = await getPublicActiveSurvey(controller.signal)
        if (!controller.signal.aborted) setPeriod(active)
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(
            err instanceof ApiClientError
              ? err.message
              : 'Gagal memuat periode survei aktif.',
          )
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void load()
    return () => {
      controller.abort()
    }
  }, [])

  async function handleLookup() {
    if (searching) return
    setError(null)
    setStudent(null)
    setSearching(true)
    try {
      const found = await lookupPublicSurveyStudent(nis)
      setStudent(found)
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'NIS tidak ditemukan pada daftar santri aktif.',
      )
    } finally {
      setSearching(false)
    }
  }

  async function handleSubmit() {
    if (!period || !student || !template || submitting) return
    for (const f of template.fields) {
      const val = answers[f.key]
      if (f.required) {
        if (val === undefined || val === null || String(val).trim() === '') {
          setError(`Pertanyaan "${f.label}" wajib diisi.`)
          return
        }
      }
      if (
        f.type === 'rating_5' &&
        f.comment?.enabled &&
        f.comment.required &&
        f.comment.key
      ) {
        const shouldShow =
          f.comment.showWhenRatingLTE === undefined ||
          (typeof val === 'number' && val <= f.comment.showWhenRatingLTE)
        if (shouldShow && String(answers[f.comment.key] ?? '').trim() === '') {
          setError(
            `Komentar untuk "${f.comment.label ?? f.label}" wajib diisi.`,
          )
          return
        }
      }
    }
    setError(null)
    setSubmitting(true)
    try {
      await submitPublicSurveyResponse(period.id, student.nis, answers)
      setSubmitted(true)
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal mengirim jawaban survei.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  const template = period ? parseTemplate(period.template) : null

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 py-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Formulir Survei Santri SIGAP
        </h1>
        <p className="text-sm text-muted-foreground">
          Pengisian survei tidak memerlukan login. Masukkan NIS santri aktif
          Anda untuk mulai mengisi.
        </p>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertTitle>Perhatian</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {loading ? (
        <p className="text-sm text-muted-foreground">Memuat survei aktif...</p>
      ) : !period || !template ? (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            Saat ini tidak ada periode survei yang sedang aktif.
          </CardContent>
        </Card>
      ) : submitted ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CheckCircle2 className="size-5 text-emerald-600" />
              Terima Kasih! Jawaban Survei Tersimpan
            </CardTitle>
            <CardDescription>
              Respons Anda untuk periode {period.name} telah tercatat.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{template.title}</CardTitle>
              <CardDescription>Periode aktif: {period.name}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="public-survey-nis">NIS Santri</Label>
                <div className="flex gap-2">
                  <Input
                    id="public-survey-nis"
                    value={nis}
                    onChange={(e) => setNis(e.target.value)}
                    placeholder="Masukkan NIS Anda"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void handleLookup()}
                    disabled={!nis.trim()}
                  >
                    <Search className="mr-2 size-4" />
                    Cari NIS
                  </Button>
                </div>
              </div>

              {student && (
                <div className="rounded-lg border p-3 text-sm">
                  <div className="font-medium">{student.name}</div>
                  <div className="text-xs text-muted-foreground">
                    NIS {student.nis} • {student.dormitoryName ?? '-'}
                  </div>
                  {student.alreadySubmitted && (
                    <Badge variant="secondary" className="mt-2">
                      Sudah mengisi survei periode ini
                    </Badge>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {student && !student.alreadySubmitted && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Pertanyaan Survei</CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                {template.fields.map((f) => (
                  <div key={f.key} className="space-y-2">
                    <Label>
                      {f.label}{' '}
                      {f.required && (
                        <span className="text-destructive">*</span>
                      )}
                    </Label>
                    {f.type === 'rating_5' && (
                      <div className="space-y-3">
                        <div className="flex flex-wrap gap-2">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <Button
                              key={n}
                              type="button"
                              size="sm"
                              variant={
                                answers[f.key] === n ? 'default' : 'outline'
                              }
                              onClick={() =>
                                setAnswers((prev) => ({ ...prev, [f.key]: n }))
                              }
                            >
                              {n}
                            </Button>
                          ))}
                        </div>
                        {f.comment?.enabled &&
                          f.comment.key &&
                          (f.comment.showWhenRatingLTE === undefined ||
                            (typeof answers[f.key] === 'number' &&
                              (answers[f.key] as number) <=
                                f.comment.showWhenRatingLTE)) && (
                            <div className="space-y-1.5 pl-2 border-l-2 border-muted">
                              <Label htmlFor={`survey-comment-${f.comment.key}`}>
                                {f.comment.label ?? 'Komentar / Alasan Penilaian'}{' '}
                                {f.comment.required && (
                                  <span className="text-destructive">*</span>
                                )}
                              </Label>
                              <Textarea
                                id={`survey-comment-${f.comment.key}`}
                                rows={2}
                                disabled={submitting}
                                value={String(answers[f.comment.key] ?? '')}
                                onChange={(e) => {
                                  const commentKey = f.comment?.key
                                  if (!commentKey) return
                                  setAnswers((prev) => ({
                                    ...prev,
                                    [commentKey]: e.target.value,
                                  }))
                                }}
                                placeholder="Tulis komentar atau alasan penilaian..."
                              />
                            </div>
                          )}
                      </div>
                    )}
                    {f.type === 'nps_11' && (
                      <div className="flex flex-wrap gap-1.5">
                        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                          <Button
                            key={n}
                            type="button"
                            size="sm"
                            variant={
                              answers[f.key] === n ? 'default' : 'outline'
                            }
                            onClick={() =>
                              setAnswers((prev) => ({ ...prev, [f.key]: n }))
                            }
                          >
                            {n}
                          </Button>
                        ))}
                      </div>
                    )}
                    {f.type === 'text_long' && (
                      <Textarea
                        rows={3}
                        disabled={submitting}
                        value={String(answers[f.key] ?? '')}
                        onChange={(e) =>
                          setAnswers((prev) => ({
                            ...prev,
                            [f.key]: e.target.value,
                          }))
                        }
                        placeholder="Tulis jawaban Anda..."
                      />
                    )}
                  </div>
                ))}

                <Button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSubmit()}
                  className="w-full sm:w-auto"
                >
                  {submitting ? (
                    <Loader2
                      aria-hidden="true"
                      className="mr-2 size-4 animate-spin"
                    />
                  ) : (
                    <Send aria-hidden="true" className="mr-2 size-4" />
                  )}
                  {submitting ? 'Mengirim...' : 'Kirim Jawaban Survei'}
                </Button>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  )
}
