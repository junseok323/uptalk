// 엑셀 파일을 읽는 워커. 앞에 SheetJS(전역 XLSX)가 붙어서 돈다 (sheet.js). 이 파일은 글자 그대로 들어가므로 import 를 쓰지 않는다
/* global XLSX */
const MAX_ROWS = 3000, MAX_COLS = 200

const attr = (tag, name) => { const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag); return m ? m[1] : null }
const all = (xml, name) => xml.match(new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*?)?(?:/>|>[\\s\\S]*?</(?:\\w+:)?${name}>)`, 'g')) || []
const one = (xml, name) => all(xml, name)[0] || ''
const inner = (xml, name) => one(xml, name).replace(/^<[^>]*>/, '')

const INDEXED = '000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 800000 008000 000080 808000 800080 008080 C0C0C0 808080 9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF 000080 FF00FF FFFF00 00FFFF 800080 800000 008080 0000FF 00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333'.split(' ')

function tinted(hex, tint) {
  if (!tint) return '#' + hex
  const c = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16))
  return '#' + c.map((v) => Math.round(tint < 0 ? v * (1 + tint) : v + (255 - v) * tint).toString(16).padStart(2, '0')).join('')
}

// xlsx 의 styles.xml → 칸 모양 목록 (SheetJS 무료판은 글꼴·테두리를 안 알려 줘서 직접 읽는다)
function readStyles(text) {
  const xml = text('xl/styles.xml')
  if (!xml) return []
  const theme = inner(text('xl/theme/theme1.xml'), 'clrScheme')
  const tc = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink']
    .map((n) => { const t = one(theme, n); return /srgbClr val="(\w{6})"/.exec(t)?.[1] || /lastClr="(\w{6})"/.exec(t)?.[1] || null })
  const color = (xml, name) => {
    const t = new RegExp(`<(?:\\w+:)?${name}\\s[^>]*>`).exec(xml)?.[0]
    if (!t) return null
    const tint = Number(attr(t, 'tint')) || 0, rgb = attr(t, 'rgb'), th = attr(t, 'theme'), ix = attr(t, 'indexed')
    const hex = rgb && /^\w{6,8}$/.test(rgb) ? rgb.slice(-6) : th != null ? tc[th] : ix != null ? INDEXED[ix] : null
    return hex ? tinted(hex, tint) : null
  }
  const on = (xml, name) => { const t = new RegExp(`<(?:\\w+:)?${name}(\\s[^>]*)?/?>`).exec(xml)?.[0]; return !!t && !/val="(0|false|none)"/.test(t) }
  const fonts = all(inner(xml, 'fonts'), 'font').map((f) => ({
    fontSize: `${Number(/<(?:\w+:)?sz\s+val="([\d.]+)"/.exec(f)?.[1]) || 11}pt`, color: color(f, 'color') || undefined,
    fontWeight: on(f, 'b') ? 700 : undefined, fontStyle: on(f, 'i') ? 'italic' : undefined,
    textDecoration: [on(f, 'u') && 'underline', on(f, 'strike') && 'line-through'].filter(Boolean).join(' ') || undefined
  }))
  const fills = all(inner(xml, 'fills'), 'fill').map((f) => {
    const p = /patternType="(\w+)"/.exec(f)?.[1]
    return p && p !== 'none' ? { background: color(f, 'fgColor') || (p === 'solid' ? undefined : '#ddd') } : {}
  })
  const W = { hair: '1px dotted', dotted: '1px dotted', dashed: '1px dashed', dashDot: '1px dashed', dashDotDot: '1px dashed', thin: '1px solid', medium: '2px solid', mediumDashed: '2px dashed', mediumDashDot: '2px dashed', mediumDashDotDot: '2px dashed', slantDashDot: '2px dashed', thick: '3px solid', double: '3px double' }
  const borders = all(inner(xml, 'borders'), 'border').map((b) => {
    const o = {}
    for (const [k, css] of [['left', 'borderLeft'], ['right', 'borderRight'], ['top', 'borderTop'], ['bottom', 'borderBottom']]) {
      const s = one(b, k), w = W[attr(s, 'style')]
      if (w) o[css] = `${w} ${color(s, 'color') || '#000'}`
    }
    return o
  })
  return all(inner(xml, 'cellXfs'), 'xf').map((x) => {
    const al = /<(?:\w+:)?alignment\s[^>]*>/.exec(x)?.[0] || ''
    const h = attr(al, 'horizontal'), v = attr(al, 'vertical')
    const s = { ...fonts[attr(x, 'fontId') || 0], ...fills[attr(x, 'fillId') || 0], ...borders[attr(x, 'borderId') || 0] }
    if (h && h !== 'general') s.textAlign = { centerContinuous: 'center', distributed: 'center', fill: 'left' }[h] || h
    s.verticalAlign = { top: 'top', center: 'middle', justify: 'top', distributed: 'middle' }[v] || 'bottom'
    if (attr(al, 'wrapText') === '1') s.whiteSpace = 'pre-wrap'
    const ind = Number(attr(al, 'indent'))
    if (ind) s[h === 'right' ? 'paddingRight' : 'paddingLeft'] = 3 + ind * 9
    return s
  })
}

function read(buf) {
  const u8 = new Uint8Array(buf)
  const wb = XLSX.read(u8, { type: 'array', cellStyles: true, cellFormula: false, cellHTML: false, dateNF: 'yyyy-mm-dd', sheetRows: MAX_ROWS + 1 })
  const zip = u8[0] === 0x50 && u8[1] === 0x4b ? XLSX.CFB.read(u8, { type: 'array' }) : null
  const dec = new TextDecoder()
  const text = (p) => { const f = zip && XLSX.CFB.find(zip, '/' + p); return f?.content ? dec.decode(new Uint8Array(f.content)) : '' }
  const styles = readStyles(text)
  const rels = Object.fromEntries((text('xl/_rels/workbook.xml.rels').match(/<(?:\w+:)?Relationship\s[^>]*>/g) || []).map((t) => [attr(t, 'Id'), attr(t, 'Target')]))
  const files = Object.fromEntries((text('xl/workbook.xml').match(/<(?:\w+:)?sheet\s[^>]*>/g) || []).map((t, i) => [i, rels[attr(t, 'r:id')]]))

  const sheets = []
  wb.SheetNames.forEach((name, i) => {
    if (wb.Workbook?.Sheets?.[i]?.Hidden) return
    const ws = wb.Sheets[name]
    const target = files[i] && (files[i][0] === '/' ? files[i].slice(1) : 'xl/' + files[i])
    const xml = target ? text(target) : ''
    const styleOf = {}
    for (const m of xml.matchAll(/<(?:\w+:)?c\s([^>]*)>/g)) { const r = /\br="([A-Z]+\d+)"/.exec(m[1]), s = /\bs="(\d+)"/.exec(m[1]); if (r && s) styleOf[r[1]] = +s[1] }

    // 내용이 있거나 모양(테두리·색)이 있는 마지막 칸까지만
    const looks = styles.map((s) => !!(s.background || s.borderLeft || s.borderRight || s.borderTop || s.borderBottom))
    const merges = ws['!merges'] || []
    let lastR = -1, lastC = -1
    const seen = (r, c) => { if (r > lastR) lastR = r; if (c > lastC) lastC = c }
    for (const a in ws) if (a[0] !== '!' && (ws[a].w || ws[a].v != null)) { const p = XLSX.utils.decode_cell(a); seen(p.r, p.c) }
    const textR = lastR, textC = lastC
    for (const a in styleOf) if (looks[styleOf[a]]) { const p = XLSX.utils.decode_cell(a); if (p.r <= textR + 60 && p.c <= textC + 20) seen(p.r, p.c) }
    for (const m of merges) if (m.s.r <= lastR && m.s.c <= lastC) seen(m.e.r, m.e.c)
    const more = lastR >= MAX_ROWS || lastC >= MAX_COLS
    lastR = Math.min(lastR, MAX_ROWS - 1); lastC = Math.min(lastC, MAX_COLS - 1)

    const colInfo = ws['!cols'] || [], rowInfo = ws['!rows'] || []
    const defW = Number(/<(?:\w+:)?sheetFormatPr\s[^>]*defaultColWidth="([\d.]+)"/.exec(xml)?.[1]) || 0
    const showC = [], cols = []
    for (let c = 0; c <= lastC; c++) if (!colInfo[c]?.hidden) { showC.push(c); cols.push(Math.max(8, Math.round(colInfo[c]?.wpx || (defW ? defW * 7 + 5 : 72)))) }
    const start = {}, covered = new Set()
    const hiddenR = (r) => !!rowInfo[r]?.hidden
    for (const m of merges) {
      const er = Math.min(m.e.r, lastR), ec = Math.min(m.e.c, lastC)
      let rs = 0, cs = 0, r0 = -1, c0 = -1
      for (let r = m.s.r; r <= er; r++) if (!hiddenR(r)) { rs++; if (r0 < 0) r0 = r }
      for (let c = m.s.c; c <= ec; c++) if (!colInfo[c]?.hidden) { cs++; if (c0 < 0) c0 = c }
      if (!rs || !cs) continue
      for (let r = r0; r <= er; r++) for (let c = c0; c <= ec; c++) covered.add(r * 1000 + c)
      covered.delete(r0 * 1000 + c0)
      start[r0 * 1000 + c0] = { rs, cs, from: XLSX.utils.encode_cell(m.s), to: XLSX.utils.encode_cell({ r: er, c: ec }) }
    }
    const wide = {} // 숫자·날짜가 잘려서 다른 값으로 읽히지 않게, 좁은 열은 넓힌다
    const rows = []
    for (let r = 0; r <= lastR; r++) {
      if (hiddenR(r)) continue
      const cells = []
      for (const c of showC) {
        const key = r * 1000 + c
        if (covered.has(key)) continue
        const m = start[key], a = m?.from || XLSX.utils.encode_cell({ r, c }), x = ws[a]
        const o = {}
        const t = x ? (x.w ?? (x.v == null ? '' : String(x.v))) : ''
        if (t) o.t = t
        if (x && t && (x.t === 'n' || x.t === 'd')) o.n = 1
        if (x && (x.t === 'b' || x.t === 'e')) o.m = 1
        if (styleOf[a] != null) o.s = styleOf[a]
        else if (!zip && x?.s?.fgColor?.rgb && x.s.patternType && x.s.patternType !== 'none') o.bg = '#' + x.s.fgColor.rgb.slice(-6)
        if (o.bg) { const [R, G, B] = [1, 3, 5].map((k) => parseInt(o.bg.slice(k, k + 2), 16)); if (R * 0.3 + G * 0.59 + B * 0.11 < 128) o.fg = '#fff' } // xls 는 글자색을 못 읽는다
        if (o.n && !m) wide[c] = Math.max(wide[c] || 0, Math.ceil([...t].reduce((a, ch) => a + (ch > '\u1100' ? 1 : /[.,: ]/.test(ch) ? 0.32 : 0.6), 0) * (parseFloat(styles[o.s]?.fontSize) || 11) * 1.34 + 10))
        if (m) { o.cs = m.cs; o.rs = m.rs; if (styleOf[m.to] != null) o.e = styleOf[m.to] } // 합친 칸의 오른쪽·아래 테두리는 끝 칸에 있다
        cells.push(o)
      }
      rows.push({ n: r + 1, h: Math.round(rowInfo[r]?.hpx || 0), cells })
    }
    showC.forEach((c, k) => { if (wide[c] > cols[k]) cols[k] = Math.min(400, wide[c]) })
    sheets.push({ name, cols, letters: showC.map((c) => XLSX.utils.encode_col(c)), rows, more, grid: !/<(?:\w+:)?sheetView\s[^>]*showGridLines="0"/.test(xml), extra: /<(?:\w+:)?drawing\s/.test(xml) })
  })
  return { styles, sheets }
}

self.onmessage = (e) => {
  try { self.postMessage(read(e.data)) } catch (x) { self.postMessage({ error: String(x?.message || x) }) }
}
