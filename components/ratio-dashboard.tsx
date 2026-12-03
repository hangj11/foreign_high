'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Clock3, ExternalLink, RefreshCw } from 'lucide-react'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'

type Unit = { name: string; capacity: number; applicants: number; ratio: number }
type Track = { name: string; capacity: number; applicants: number; ratio: number; units: Unit[] }
type SchoolData = {
  id: string; name: string; url: string; asOf: string | null
  total: { capacity: number; applicants: number; ratio: number } | null
  tracks: Track[]; error?: boolean
}
type FlatUnit = Unit & { school: string; schoolId: string; url: string; track: string; unitName: string; language: string }
type SchoolComparison = { schoolId: string; school: string; capacity: number; applicants: number; ratio: number }
type Tab = { id: string; label: string }

const SCHOOL_NAMES = [
  { id: 'ewha', name: '이화외고' }, { id: 'myungduk', name: '명덕외고' },
  { id: 'hanyoung', name: '한영외고' }, { id: 'seoul', name: '서울외고' }, { id: 'daewon', name: '대원외고' }, { id: 'daeil', name: '대일외고' },
]
const LANGUAGE_KEYWORDS = [
  { label: '일본어', keyword: '일본' }, { label: '중국어', keyword: '중국' },
  { label: '영어', keyword: '영어' }, { label: '독일어', keyword: '독일' },
  { label: '프랑스어', keyword: '프랑스' }, { label: '스페인어', keyword: '스페인' },
  { label: '러시아어', keyword: '러시아' },
] as const
const LANGUAGE_TABS: Tab[] = LANGUAGE_KEYWORDS.map(({ label }) => ({ id: label, label }))
const SCHOOL_TAB: Tab = { id: 'schools', label: '학교별' }
const LANGUAGE_BY_ID = new Map(LANGUAGE_TABS.map((tab) => [tab.id, tab]))

type RatioTone = 'below' | 'normal' | 'high' | 'critical'
type SortMode = 'high' | 'low' | 'school'
function tone(ratio: number): RatioTone {
  if (ratio < 1) return 'below'
  if (ratio < 3) return 'normal'
  if (ratio < 5) return 'high'
  return 'critical'
}
function toneLabel(ratio: number) { return ratio < 1 ? '미달' : '경쟁' }
function formatRatio(ratio: number) { return `${ratio.toFixed(2)} : 1` }
function formatTime(date: Date | null) {
  return date ? date.toLocaleTimeString('ko-KR', { hour12: false }) : '--:--:--'
}
function classifyLanguage(unitName: string) {
  return LANGUAGE_KEYWORDS.find(({ keyword }) => unitName.includes(keyword))?.label ?? '기타'
}
function RatioBadge({ ratio }: { ratio: number }) {
  return <Badge className={`ratio-badge ratio-${tone(ratio)}`}>{toneLabel(ratio)} · {formatRatio(ratio)}</Badge>
}
function ProgressLine({ applicants, capacity, ratio }: { applicants: number; capacity: number; ratio: number }) {
  const percent = capacity > 0 ? Math.min((applicants / capacity) * 100, 100) : 0
  return <Progress aria-label={`모집 인원 대비 지원 ${Math.round(percent)}%`} value={percent} className={`ratio-progress progress-${tone(ratio)}`} />
}

export function RatioDashboard() {
  const [data, setData] = useState<SchoolData[]>([])
  const [selected, setSelected] = useState('일본어')
  const [selectedSchoolId, setSelectedSchoolId] = useState<string | null>(null)
  const [sortMode, setSortMode] = useState<SortMode>('high')
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [increases, setIncreases] = useState<Record<string, number>>({})
  const [retrying, setRetrying] = useState<string | null>(null)
  const [slideDirection, setSlideDirection] = useState<'next' | 'previous'>('next')
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const touchStart = useRef<{ x: number; y: number } | null>(null)

  const refresh = useCallback(async (schoolId?: string) => {
    if (schoolId) setRetrying(schoolId)
    setRefreshing(true)
    try {
      const response = await fetch('/api/ratio', { cache: 'no-store' })
      if (!response.ok) throw new Error('경쟁률 데이터를 가져오지 못했습니다.')
      const incoming = (await response.json()) as SchoolData[]
      setData((previous) => {
        const nextIncreases: Record<string, number> = {}
        for (const school of incoming) {
          const prior = previous.find((item) => item.id === school.id)
          const delta = (school.total?.applicants ?? 0) - (prior?.total?.applicants ?? 0)
          if (prior && delta > 0) nextIncreases[school.id] = delta
        }
        if (Object.keys(nextIncreases).length) {
          setIncreases((current) => ({ ...current, ...nextIncreases }))
          window.setTimeout(() => setIncreases((current) => {
            const updated = { ...current }
            Object.keys(nextIncreases).forEach((key) => delete updated[key])
            return updated
          }), 2000)
        }
        return incoming
      })
      setLastUpdated(new Date())
    } catch {
      if (!data.length) setData(SCHOOL_NAMES.map((school) => ({ ...school, url: '', asOf: null, total: null, tracks: [], error: true })))
    } finally {
      setLoading(false)
      setRefreshing(false)
      setRetrying(null)
    }
  }, [data.length])

  useEffect(() => {
    void refresh()
    const interval = window.setInterval(() => {
      if (!document.hidden) void refresh()
    }, 30_000)
    const onVisibility = () => { if (!document.hidden) void refresh() }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [refresh])

  const units = useMemo<FlatUnit[]>(() => data.flatMap((school) => school.tracks.flatMap((track) =>
    track.units.map((unit) => ({
      ...unit, school: school.name, schoolId: school.id, url: school.url, track: track.name,
      unitName: unit.name, language: classifyLanguage(unit.name),
    })),
  )), [data])
  const tabs = useMemo(() => {
    // 데이터가 아직 없거나 불러오기에 실패해도 언어 탭은 항상 보이게 한다.
    if (units.length === 0) return [...LANGUAGE_TABS, SCHOOL_TAB]
    const present = new Set(units.map((unit) => unit.language))
    return [
      ...LANGUAGE_TABS.filter((tab) => present.has(tab.id)),
      ...(present.has('기타') ? [{ id: '기타', label: '기타' }] : []),
      SCHOOL_TAB,
    ]
  }, [units])
  const selectedTab = tabs.some((tab) => tab.id === selected) ? selected : (tabs.some((tab) => tab.id === '일본어') ? '일본어' : tabs[0]?.id ?? '일본어')
  const selectedSchool = data.find((school) => school.id === selectedSchoolId)
  const languageRows = useMemo(() => units.filter((unit) => unit.language === selectedTab), [units, selectedTab])
  const sortedRows = useMemo(() => [...languageRows].sort((a, b) => {
    if (sortMode === 'high') return b.ratio - a.ratio || b.applicants - a.applicants || a.school.localeCompare(b.school, 'ko')
    if (sortMode === 'low') return a.ratio - b.ratio || b.applicants - a.applicants || a.school.localeCompare(b.school, 'ko')
    return a.school.localeCompare(b.school, 'ko') || b.ratio - a.ratio || b.applicants - a.applicants
  }), [languageRows, sortMode])
  const summary = useMemo(() => {
    const capacity = languageRows.reduce((sum, unit) => sum + unit.capacity, 0)
    const applicants = languageRows.reduce((sum, unit) => sum + unit.applicants, 0)
    return { capacity, applicants, ratio: capacity > 0 ? applicants / capacity : 0 }
  }, [languageRows])
  const schoolComparisons = useMemo(() => {
    const grouped = new Map<string, SchoolComparison>()
    for (const unit of languageRows) {
      const current = grouped.get(unit.schoolId) ?? {
        schoolId: unit.schoolId,
        school: unit.school,
        capacity: 0,
        applicants: 0,
        ratio: 0,
      }
      current.capacity += unit.capacity
      current.applicants += unit.applicants
      current.ratio = current.capacity > 0 ? current.applicants / current.capacity : 0
      grouped.set(unit.schoolId, current)
    }
    return [...grouped.values()].sort((a, b) => b.ratio - a.ratio || a.school.localeCompare(b.school, 'ko'))
  }, [languageRows])
  const activeIndex = tabs.findIndex((tab) => tab.id === selectedTab)

  const selectTab = useCallback((id: string, direction?: 'next' | 'previous') => {
    const targetIndex = tabs.findIndex((tab) => tab.id === id)
    const currentIndex = tabs.findIndex((tab) => tab.id === selectedTab)
    setSlideDirection(direction ?? (targetIndex >= currentIndex ? 'next' : 'previous'))
    setSelected(id)
    if (id !== SCHOOL_TAB.id) window.history.replaceState(null, '', `#${encodeURIComponent(id)}`)
    else window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
  }, [selectedTab, tabs])

  useEffect(() => {
    const hash = decodeURIComponent(window.location.hash.slice(1))
    if (hash && LANGUAGE_BY_ID.has(hash)) setSelected(hash)
  }, [])

  useEffect(() => {
    tabRefs.current[selectedTab]?.scrollIntoView({ inline: 'center', behavior: 'smooth', block: 'nearest' })
  }, [selectedTab])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      const target = event.target as HTMLElement | null
      if (target?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName ?? '')) return
      const nextIndex = activeIndex + (event.key === 'ArrowRight' ? 1 : -1)
      if (nextIndex < 0 || nextIndex >= tabs.length) return
      event.preventDefault()
      selectTab(tabs[nextIndex].id, event.key === 'ArrowRight' ? 'next' : 'previous')
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeIndex, selectTab, tabs])

  const handleTouchEnd = (event: React.TouchEvent<HTMLElement>) => {
    const start = touchStart.current
    touchStart.current = null
    if (!start) return
    const touch = event.changedTouches[0]
    const deltaX = touch.clientX - start.x
    const deltaY = touch.clientY - start.y
    if (Math.abs(deltaX) < 60 || Math.abs(deltaX) <= Math.abs(deltaY)) return
    const direction = deltaX < 0 ? 'next' : 'previous'
    const nextIndex = activeIndex + (direction === 'next' ? 1 : -1)
    if (nextIndex < 0 || nextIndex >= tabs.length) return
    selectTab(tabs[nextIndex].id, direction)
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto min-h-screen w-full max-w-6xl overflow-x-clip border-x border-border/70 bg-background shadow-sm">
        <header className="px-4 pb-1 pt-[max(env(safe-area-inset-top),1rem)] md:px-8">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="mb-1 text-[11px] font-semibold tracking-[0.18em] text-primary">SEOUL · ADMISSIONS</p>
              <h1 className="text-[19px] font-bold tracking-tight">서울 외고 실시간 경쟁률</h1>
            </div>
            <Button variant="outline" size="icon-lg" className="shrink-0 rounded-full" onClick={() => void refresh()} disabled={refreshing} aria-label="경쟁률 새로고침">
              <RefreshCw className={refreshing ? 'animate-spin' : ''} aria-hidden="true" />
            </Button>
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
            <Clock3 className="size-3.5" aria-hidden="true" />
            <span>마지막 갱신: <time className="tabular-nums">{formatTime(lastUpdated)}</time></span>
            <span aria-hidden="true">·</span><span>자동 새로고침 30초</span>
          </div>
          
        </header>
        <div className="sticky top-0 z-30 border-b border-border/80 bg-background/95 px-4 py-2 backdrop-blur-md md:px-8">
<nav aria-label="언어 및 학교별 탭" className="overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
            <div className="flex w-max min-w-full gap-2">
              {tabs.map((tab) => {
                const count = tab.id === SCHOOL_TAB.id ? null : units.filter((unit) => unit.language === tab.id).length
                const active = selectedTab === tab.id
                return <button
                  key={tab.id}
                  ref={(node) => { tabRefs.current[tab.id] = node }}
                  type="button"
                  onClick={() => selectTab(tab.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-full border px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-muted-foreground hover:bg-muted'}`}
                >{tab.label}{count !== null && <span className={`text-xs tabular-nums ${active ? 'opacity-80' : 'text-muted-foreground'}`}>{count}</span>}</button>
              })}
            </div>
          </nav>
        </div>

        <main
          className="min-h-[60vh] touch-pan-y px-4 pb-8 pt-5 md:px-8 md:pt-7"
          onTouchStart={(event) => { const touch = event.touches[0]; touchStart.current = { x: touch.clientX, y: touch.clientY } }}
          onTouchEnd={handleTouchEnd}
        >
          <div key={selectedTab} className={`tab-panel-${slideDirection}`}>
            {selectedTab === SCHOOL_TAB.id ? (
              <section aria-label="학교별 경쟁률 비교">
                {selectedSchoolId && selectedSchool ? (
                  <>
                    <Button variant="ghost" className="mb-3 min-h-11 px-2" onClick={() => setSelectedSchoolId(null)}>← 학교 목록</Button>
                    {selectedSchool.error || !selectedSchool.total ? <ErrorCard school={selectedSchool} retrying={retrying === selectedSchool.id} onRetry={() => void refresh(selectedSchool.id)} /> : <div className="rounded-2xl border border-border bg-card p-3 md:p-5"><SchoolDetail school={selectedSchool} increase={increases[selectedSchool.id]} /></div>}
                  </>
                ) : <>
                  <div className="mb-4"><h2 className="text-base font-bold">학교별 현황</h2><p className="mt-1 text-xs text-muted-foreground">접수 현황을 한눈에 비교해 보세요</p></div>
                  {loading ? <div className="flex flex-col gap-3">{SCHOOL_NAMES.map((school) => <Card key={school.id}><CardContent className="flex flex-col gap-4 p-4"><Skeleton className="h-5 w-28"/><Skeleton className="h-8 w-36"/><Skeleton className="h-2 w-full"/></CardContent></Card>)}</div> : <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{SCHOOL_NAMES.map((school) => {
                    const item = data.find((entry) => entry.id === school.id) ?? {
                      ...school, url: '', asOf: null, total: null, tracks: [], error: true,
                    }
                    if (item.error || !item.total) return <ErrorCard key={item.id} school={item} retrying={retrying === item.id} onRetry={() => void refresh(item.id)} />
                    return <SchoolCard key={item.id} school={item} increase={increases[item.id]} onClick={() => setSelectedSchoolId(item.id)} />
                  })}</div>}
                </>}
              </section>
            ) : (
              <section aria-label={`${selectedTab} 학과별 경쟁률`}>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div><p className="text-xs font-semibold tracking-wide text-primary">LANGUAGE OVERVIEW</p><h2 className="mt-1 text-xl font-bold">{selectedTab} 경쟁률</h2></div>
                  <div role="group" aria-label="정렬 방식" className="flex rounded-full border border-border bg-muted/60 p-1">
                    {([{ id: 'high', label: '높은순' }, { id: 'low', label: '낮은순' }, { id: 'school', label: '학교순' }] as const).map((option) => <button key={option.id} type="button" aria-pressed={sortMode === option.id} onClick={() => setSortMode(option.id)} className={`min-h-9 rounded-full px-3 text-xs font-semibold transition-colors ${sortMode === option.id ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>{option.label}</button>)}
                  </div>
                </div>
                <Card className="mb-4 border-primary/20">
                  <CardContent className="grid grid-cols-3 gap-2 p-4">
                    <div><p className="text-[11px] text-muted-foreground">모집 합계</p><p className="mt-1 text-lg font-bold tabular-nums">{summary.capacity.toLocaleString()}</p></div>
                    <div><p className="text-[11px] text-muted-foreground">지원 합계</p><p className="mt-1 text-lg font-bold tabular-nums">{summary.applicants.toLocaleString()}</p></div>
                    <div><p className="text-[11px] text-muted-foreground">전체 경쟁률</p><p className={`mt-1 text-lg font-bold tabular-nums ratio-text-${tone(summary.ratio)}`}>{formatRatio(summary.ratio)}</p></div>
                  </CardContent>
                </Card>
                <SchoolComparisonList
                  rows={schoolComparisons}
                  loading={loading}
                  onSelectSchool={(schoolId) => {
                    setSelectedSchoolId(schoolId)
                    selectTab(SCHOOL_TAB.id)
                  }}
                />
                <div className="mb-3 mt-7"><h3 className="text-sm font-bold">학과별 상세 비교</h3><p className="mt-1 text-xs text-muted-foreground">학과별 모집·지원 현황을 확인하세요</p></div>
                {loading ? <div className="grid gap-3 md:grid-cols-2">{[0, 1, 2].map((key) => <Card key={key}><CardContent className="flex flex-col gap-3 p-4"><Skeleton className="h-5 w-36"/><Skeleton className="h-8 w-24"/><Skeleton className="h-2 w-full"/></CardContent></Card>)}</div> : sortedRows.length ? (
                  <div className="grid gap-3 md:grid-cols-2">{sortedRows.map((unit, index) => <LanguageUnitCard key={`${unit.schoolId}-${unit.track}-${unit.unitName}-${index}`} unit={unit} rank={index + 1} />)}</div>
                ) : <Card><CardContent className="p-6 text-center text-sm text-muted-foreground">표시할 학과 정보가 없습니다.</CardContent></Card>}
              </section>
            )}
          </div>
          <footer className="mt-8 border-t border-border pt-4 text-[11px] leading-relaxed text-muted-foreground">
            데이터 출처: 진학사 유웨이어플라이 경쟁률 서비스. 본 앱은 비공식이며 실제 접수 현황과 차이가 있을 수 있습니다.
          </footer>
        </main>
      </div>
    </div>
  )
}

function SchoolComparisonList({
  rows,
  loading,
  onSelectSchool,
}: {
  rows: SchoolComparison[]
  loading: boolean
  onSelectSchool: (schoolId: string) => void
}) {
  return (
    <Card className="mt-5">
      <CardHeader className="pb-3">
        <h3 className="text-sm font-bold">학교별 경쟁률 비교</h3>
        <p className="text-xs text-muted-foreground">선택한 언어의 모집·지원 현황을 학교별로 비교합니다.</p>
      </CardHeader>
      <CardContent className="flex flex-col gap-1">
        {loading && rows.length === 0 ? (
          [0, 1, 2].map((key) => (
            <div key={key} className="grid gap-3 rounded-xl px-3 py-3 md:grid-cols-4">
              <Skeleton className="h-5 w-28" />
              <Skeleton className="h-5 w-16" />
              <Skeleton className="h-5 w-16" />
              <Skeleton className="h-2 w-full self-center" />
            </div>
          ))
        ) : rows.length ? (
          rows.map((row, index) => (
            <button
              key={row.schoolId}
              type="button"
              onClick={() => onSelectSchool(row.schoolId)}
              aria-label={`${row.school} 상세 보기, 경쟁률 ${formatRatio(row.ratio)}`}
              className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 rounded-xl px-3 py-3 text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:grid-cols-[minmax(10rem,1.2fr)_minmax(5rem,.7fr)_minmax(5rem,.7fr)_minmax(10rem,1.2fr)] md:grid-rows-[auto_auto]"
            >
              <span className="flex min-w-0 items-center gap-3 md:col-start-1 md:row-start-1">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold tabular-nums text-muted-foreground">{index + 1}</span>
                <span className="truncate text-sm font-semibold">{row.school}</span>
              </span>
              <span className="col-start-2 row-span-2 row-start-1 text-right md:col-start-4 md:row-start-1 md:text-left">
                <span className="block text-lg font-bold tabular-nums">{formatRatio(row.ratio)}</span>
                <ProgressLine applicants={row.applicants} capacity={row.capacity} ratio={row.ratio} />
              </span>
              <span className="col-start-1 col-span-1 row-start-2 grid grid-cols-2 gap-3 text-xs text-muted-foreground md:contents">
                <span className="md:col-start-2 md:row-start-1">모집 <b className="tabular-nums text-foreground">{row.capacity.toLocaleString()}</b></span>
                <span className="md:col-start-3 md:row-start-1">지원 <b className="tabular-nums text-foreground">{row.applicants.toLocaleString()}</b></span>
              </span>
            </button>
          ))
        ) : (
          <p className="py-5 text-center text-sm text-muted-foreground">비교할 학교 데이터가 없습니다.</p>
        )}
      </CardContent>
    </Card>
  )
}

function LanguageUnitCard({ unit, rank }: { unit: FlatUnit; rank: number }) {
  const trackLabel = unit.track.includes('사회통합') ? '사회통합' : unit.track.includes('일반') ? '일반' : unit.track
  return <a href={unit.url || undefined} target="_blank" rel="noopener noreferrer" className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`${unit.school} ${unit.unitName}, ${trackLabel}, 경쟁률 ${formatRatio(unit.ratio)}. 원본 페이지 새 탭에서 열기`}>
    <Card className="gap-0 py-0 transition-colors hover:bg-muted/40">
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-bold tabular-nums text-muted-foreground">{rank}</span>
            <div className="min-w-0"><h3 className="truncate text-sm font-bold">{unit.school} · {unit.unitName}</h3><Badge variant="secondary" className="mt-1.5 max-w-full truncate text-[11px]">{trackLabel}</Badge></div>
          </div>
          <div className="shrink-0 text-right"><p className={`text-xl font-bold leading-tight tabular-nums ratio-text-${tone(unit.ratio)}`}>{formatRatio(unit.ratio)}</p><RatioBadge ratio={unit.ratio}/></div>
        </div>
        <div className="mt-4 flex items-center justify-between text-xs text-muted-foreground"><span>모집 <b className="tabular-nums text-foreground">{unit.capacity.toLocaleString()}</b></span><span>지원 <b className="tabular-nums text-foreground">{unit.applicants.toLocaleString()}</b></span><ArrowUpRight className="size-4" aria-hidden="true"/></div>
        <div className="mt-2"><ProgressLine applicants={unit.applicants} capacity={unit.capacity} ratio={unit.ratio}/></div>
      </CardContent>
    </Card>
  </a>
}

function SchoolCard({ school, increase, onClick }: { school: SchoolData; increase?: number; onClick: () => void }) {
  const total = school.total!
  return <button type="button" onClick={onClick} className="w-full rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
    <Card className="gap-0 py-0 transition-colors hover:bg-muted/40">
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-2"><div className="flex min-w-0 items-center gap-2"><h3 className="truncate text-[15px] font-bold">{school.name}</h3></div><div className="flex items-center gap-1 text-[11px] text-muted-foreground"><span>{school.asOf ?? '기준 시각 확인 중'}</span><ArrowUpRight className="size-3.5" aria-hidden="true"/></div></div>
        <div className="mt-4 flex items-end justify-between gap-2"><div><p className="text-xs text-muted-foreground">현재 경쟁률</p><p className={`mt-1 text-[28px] font-bold leading-none tracking-tight tabular-nums ratio-text-${tone(total.ratio)}`}>{formatRatio(total.ratio)}</p></div><div className="pb-0.5 text-right"><RatioBadge ratio={total.ratio}/><p className="mt-2 text-xs tabular-nums text-muted-foreground">지원 <b className="font-semibold text-foreground">{total.applicants.toLocaleString()}</b> / 모집 {total.capacity.toLocaleString()}</p></div></div>
        <div className="mt-4"><ProgressLine applicants={total.applicants} capacity={total.capacity} ratio={total.ratio}/></div>
        {increase ? <span className="mt-2 inline-flex rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-primary">▲+{increase}</span> : null}
      </CardContent>
    </Card>
  </button>
}

function ErrorCard({ school, retrying, onRetry }: { school: SchoolData; retrying: boolean; onRetry: () => void }) {
  return <Card><CardContent className="flex items-center justify-between gap-3 p-4"><div><h3 className="font-semibold">{school.name}</h3><p className="mt-1 text-sm text-muted-foreground">불러오기 실패</p></div><Button variant="outline" className="min-h-11 shrink-0" onClick={onRetry} disabled={retrying}><RefreshCw className={retrying ? 'animate-spin' : ''} data-icon="inline-start"/>다시 시도</Button></CardContent></Card>
}

function SchoolDetail({ school, increase }: { school: SchoolData; increase?: number }) {
  const total = school.total!
  const defaultTrack = school.tracks.find((track) => track.name.includes('일반'))?.name
  return <div className="grid gap-5 lg:grid-cols-[minmax(17rem,.8fr)_minmax(0,1.2fr)]">
    <div><Card className="overflow-hidden border-primary/20"><CardHeader className="flex-row items-start justify-between gap-2 pb-2"><div><p className="text-xs text-muted-foreground">{school.asOf ?? '기준 시각 정보 없음'}</p><h2 className="mt-1 text-lg font-bold">{school.name} 전체 현황</h2></div><RatioBadge ratio={total.ratio}/></CardHeader>
      <CardContent className="pb-4"><p className={`text-[34px] font-bold leading-tight tracking-tight tabular-nums ratio-text-${tone(total.ratio)}`}>{formatRatio(total.ratio)}</p><div className="mt-3 grid grid-cols-2 gap-3"><div className="rounded-lg bg-muted/70 p-3"><p className="text-xs text-muted-foreground">총 모집 인원</p><p className="mt-1 text-xl font-bold tabular-nums">{total.capacity.toLocaleString()}<span className="ml-1 text-xs font-normal text-muted-foreground">명</span></p></div><div className="rounded-lg bg-muted/70 p-3"><p className="text-xs text-muted-foreground">총 지원 인원 {increase ? <span className="font-semibold text-primary">▲+{increase}</span> : null}</p><p className="mt-1 text-xl font-bold tabular-nums">{total.applicants.toLocaleString()}<span className="ml-1 text-xs font-normal text-muted-foreground">명</span></p></div></div><div className="mt-4"><ProgressLine applicants={total.applicants} capacity={total.capacity} ratio={total.ratio}/></div><a className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-md border border-input bg-background px-4 py-2 text-sm font-medium shadow-sm transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-offset-2" href={school.url} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden="true" className="size-4"/>원서접수 / 원본 보기</a></CardContent>
    </Card></div>
    <div><div className="mb-3 flex items-end justify-between"><div><h3 className="font-bold">전형별 경쟁률</h3><p className="mt-1 text-xs text-muted-foreground">전형을 눌러 학과별 현황 확인</p></div><span className="text-xs text-muted-foreground">{school.tracks.length}개 전형</span></div>
    {school.tracks.length ? <Accordion key={school.id} multiple defaultValue={defaultTrack ? [defaultTrack] : []} className="overflow-hidden rounded-xl border border-border bg-card px-4">{school.tracks.map((track) => <AccordionItem key={track.name} value={track.name}><AccordionTrigger className="min-h-14 gap-2 py-3 hover:no-underline"><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{track.name}</span><span className="mt-1 block text-xs font-normal text-muted-foreground">모집 {track.capacity.toLocaleString()} · 지원 {track.applicants.toLocaleString()}</span></span><RatioBadge ratio={track.ratio}/></AccordionTrigger><AccordionContent><div className="flex flex-col gap-2 pb-3">{track.units.length ? track.units.map((unit) => <UnitRow key={unit.name} unit={unit}/>) : <p className="px-2 py-4 text-center text-sm text-muted-foreground">세부 학과 정보가 없습니다.</p>}</div></AccordionContent></AccordionItem>)}</Accordion> : <Card><CardContent className="p-5 text-center text-sm text-muted-foreground">전형별 상세 정보를 불러오지 못했습니다.</CardContent></Card>}</div>
  </div>
}

function UnitRow({ unit }: { unit: Unit }) {
  return <div className="rounded-lg bg-muted/55 px-3 py-3"><div className="flex items-center justify-between gap-2"><h4 className="min-w-0 truncate text-sm font-semibold">{unit.name}</h4><RatioBadge ratio={unit.ratio}/></div><div className="mt-2 flex items-center justify-between text-xs text-muted-foreground"><span>모집 <b className="tabular-nums text-foreground">{unit.capacity.toLocaleString()}</b></span><span>지원 <b className="tabular-nums text-foreground">{unit.applicants.toLocaleString()}</b></span></div><div className="mt-2"><ProgressLine applicants={unit.applicants} capacity={unit.capacity} ratio={unit.ratio}/></div></div>
}
