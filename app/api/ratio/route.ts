import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

type Unit = { name: string; capacity: number; applicants: number; ratio: number }
type Track = { name: string; capacity: number; applicants: number; ratio: number; units: Unit[] }
type SchoolData = {
  id: string
  name: string
  url: string
  asOf: string | null
  total: { capacity: number; applicants: number; ratio: number } | null
  tracks: Track[]
  error?: boolean
}

const SCHOOLS = [
  { id: 'ewha', name: '이화외고', url: 'https://ratio.uwayapply.com/Sl5KfGhyNjh8TmBKJSY5SjdmVGY=' },
  { id: 'myungduk', name: '명덕외고', url: 'https://ratio.uwayapply.com/Sl5KfGhWTUolJjlKN2ZUZg==' },
  { id: 'hanyoung', name: '한영외고', url: 'https://ratio.uwayapply.com/Sl5KQ2hifEolJjlKN2ZUZg==' },
  { id: 'seoul', name: '서울외고', url: 'https://ratio.uwayapply.com/Sl5KQ2gmSiUmOUo3ZlRm' },
  { id: 'daewon', name: '대원외고', url: 'https://ratio.uwayapply.com/Sl5KQ2hOVkolJjlKN2ZUZg==' },
  { id: 'daeil', name: '대일외고', url: 'https://ratio.uwayapply.com/Sl5KQyVgOFZKJSY5SjdmVGY=' },
] as const

let cachedAt = 0
let cachedData: SchoolData[] | null = null
let inFlight: Promise<SchoolData[]> | null = null

function clean(value: string) {
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim()
}

function numberFrom(value: string, integer = true) {
  const normalized = clean(value).replace(/,/g, '')
  const match = normalized.match(/-?\d+(?:\.\d+)?/)
  if (!match) return 0
  const parsed = integer ? Number.parseInt(match[0], 10) : Number.parseFloat(match[0])
  return Number.isFinite(parsed) ? parsed : 0
}

function cells(row: string, tag: 'td' | 'th') {
  return Array.from(row.matchAll(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'gi')), (match) => clean(match[1]))
}

function parseSchool(html: string, school: (typeof SCHOOLS)[number]): SchoolData {
  const title = clean(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '')
  const titleName = title.match(/^(.*?)\s*경\s*쟁\s*률\s*서\s*비\s*스/i)?.[1]?.trim()
  const dateSection = html.match(/<span\b[^>]*id=['"]ID_DateStr['"][^>]*>([\s\S]*?)<\/span>/i)?.[1] ?? ''
  const rawDate = clean(dateSection).match(/\d{4}년\s*\d{1,2}월\s*\d{1,2}일\s*\d{1,2}시\s*\d{1,2}분\s*기준/)
  const asOf = rawDate?.[0]?.replace(/\s+/g, ' ') ?? null
  const tables = Array.from(html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi), (match) => match[1])
  const summaryTable = tables[0] ?? ''
  let total: SchoolData['total'] = null
  const totalRow = summaryTable.match(/<tr\b[^>]*id=['"]Tr_Sum_0['"][^>]*>([\s\S]*?)<\/tr>/i)?.[1]
  if (totalRow) {
    const values = cells(totalRow, 'th')
    total = { capacity: numberFrom(values[1] ?? ''), applicants: numberFrom(values[2] ?? ''), ratio: numberFrom(values[3] ?? '', false) }
  }
  const tracks: Track[] = []
  for (const rowMatch of summaryTable.matchAll(/(<tr\b[^>]*class=['"][^'"]*trFieldValue[^'"]*['"][^>]*>)([\s\S]*?)<\/tr>/gi)) {
    const key = rowMatch[1].match(/id=['"]Tr_([^'"]+?)_0['"]/i)?.[1]
    if (!key) continue
    const values = cells(rowMatch[2], 'td')
    if (values.length < 4) continue
    // 일부 학교(서울외고 등)는 "정원 내 | 일반전형"처럼 전형명이 두 칸으로 나뉘어 있어, 뒤 3칸을 숫자로 앞 칸들을 이름으로 쓴다.
    const nameParts = values.slice(0, values.length - 3)
    const nums = values.slice(values.length - 3)
    const detailPattern = new RegExp(`id=['"]Tr_${key}_[0-9]{4,}`)
    const detailTable = tables.slice(1).find((table) => detailPattern.test(table))
    const caption = detailTable ? clean(detailTable.match(/<caption\b[^>]*>([\s\S]*?)<\/caption>/i)?.[1] ?? '') : ''
    const trackName = caption || nameParts.join(' ').trim()
    const track: Track = { name: trackName, capacity: numberFrom(nums[0]), applicants: numberFrom(nums[1]), ratio: numberFrom(nums[2], false), units: [] }
    if (detailTable) {
      for (const detailRow of detailTable.matchAll(/<tr\b[^>]*class=['"][^'"]*trFieldValue[^'"]*['"][^>]*>([\s\S]*?)<\/tr>/gi)) {
        const unitValues = cells(detailRow[1], 'td')
        if (unitValues.length < 4) continue
        track.units.push({ name: unitValues[0], capacity: numberFrom(unitValues[1]), applicants: numberFrom(unitValues[2]), ratio: numberFrom(unitValues[3], false) })
      }
    }
    tracks.push(track)
  }
  // 일반전형만 표시: 일반전형이 있으면 그 전형만 남기고 총계도 일반전형 기준으로 다시 계산한다.
  const generalTracks = tracks.filter((track) => track.name.includes('일반'))
  if (generalTracks.length) {
    const capacity = generalTracks.reduce((sum, track) => sum + track.capacity, 0)
    const applicants = generalTracks.reduce((sum, track) => sum + track.applicants, 0)
    total = { capacity, applicants, ratio: capacity > 0 ? Math.round((applicants / capacity) * 100) / 100 : 0 }
    return { id: school.id, name: titleName || school.name, url: school.url, asOf, total, tracks: generalTracks }
  }
  return { id: school.id, name: titleName || school.name, url: school.url, asOf, total, tracks }
}

async function fetchSchool(school: (typeof SCHOOLS)[number]): Promise<SchoolData> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 8000)
  try {
    const response = await fetch(school.url, {
      cache: 'no-store',
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' },
    })
    if (!response.ok) throw new Error(`Upstream returned ${response.status}`)
    const buf = await response.arrayBuffer()
    return parseSchool(new TextDecoder('euc-kr').decode(buf), school)
  } catch {
    return { id: school.id, name: school.name, url: school.url, asOf: null, total: null, tracks: [], error: true }
  } finally {
    clearTimeout(timeout)
  }
}

async function getData() {
  if (cachedData && Date.now() - cachedAt < 15_000) return cachedData
  if (inFlight) return inFlight
  inFlight = Promise.allSettled(SCHOOLS.map(fetchSchool)).then((results) => results.map((result, index) =>
    result.status === 'fulfilled' ? result.value : { id: SCHOOLS[index].id, name: SCHOOLS[index].name, url: SCHOOLS[index].url, asOf: null, total: null, tracks: [], error: true },
  ))
  try {
    cachedData = await inFlight
    cachedAt = Date.now()
    return cachedData
  } finally {
    inFlight = null
  }
}

export async function GET() {
  const data = await getData()
  return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store, max-age=0' } })
}
