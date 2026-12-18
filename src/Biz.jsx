// 업체 고르기·관리, 큐엠 발주 현황 (PC·휴대폰 공용 화면 조각). 데이터는 biz.js 의 useBiz
import { useState } from 'react'
import { Modal } from './Dialogs.jsx'
import { DEPTS, isPerson } from './config.js'
import { byMonth } from './biz.js'
import { today, pd } from './util.js'

const plusDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const md = (s) => { if (!s) return ''; const d = pd(s); return `${d.getMonth() + 1}/${d.getDate()}` }
const dday = (s) => {
  if (!s) return ''
  const n = Math.round((pd(s) - pd(today())) / 864e5)
  return n === 0 ? '오늘' : n > 0 ? `D-${n}` : `${-n}일 지남`
}

// 업체 고르기: 목록 + "새 업체 추가" (바로 입력해서 추가)
export function VendorSelect({ biz, value, onChange, id = 'vendor', onManage }) {
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  if (!biz?.ready) return null
  const add = async () => {
    const v = await biz.addVendor(name)
    if (v) { onChange(v.id); setAdding(false); setName('') }
  }
  return (
    <label>업체
      {adding ? (
        <span className="vsel-add">
          <input id={id + '-new'} className="f" autoFocus maxLength={40} value={name} placeholder="새 업체 이름"
            onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }} />
          <button type="button" className="btn small" onClick={add}>추가</button>
          <button type="button" className="btn small ghost" onClick={() => setAdding(false)}>취소</button>
        </span>
      ) : (
        <select id={id} className="f" value={value || ''} onChange={(e) => {
          if (e.target.value === '__new') return setAdding(true)
          if (e.target.value === '__manage') return onManage?.()
          onChange(e.target.value || null)
        }}>
          <option value="">업체 없음</option>
          {biz.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          <option value="__new">+ 새 업체 추가…</option>
          {onManage && <option value="__manage">업체 관리…</option>}
        </select>
      )}
    </label>
  )
}

// 업체 관리: 추가·이름 바꾸기·삭제 (삭제는 등록한 사람·관리자)
export function VendorDialog({ me, isManager, biz, onClose }) {
  const [name, setName] = useState('')
  const [q, setQ] = useState('')
  const [edit, setEdit] = useState(null) // {id, name}
  const [del, setDel] = useState(null)
  const used = (id) => biz.orders.filter((o) => o.vendor_id === id).length
  const list = biz.vendors.filter((v) => !q || v.name.includes(q))
  return (
    <Modal title="업체 관리" ok="닫기" hideCancel onClose={onClose} onSubmit={() => true}>
      <div className="vadd">
        <input id="vendor-add" className="f" maxLength={40} value={name} placeholder="새 업체 이름 (예: ○○센서)"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); biz.addVendor(name).then(() => setName('')) } }} />
        <button type="button" className="btn" onClick={() => biz.addVendor(name).then(() => setName(''))}>추가</button>
      </div>
      {biz.vendors.length > 6 && <input className="f" value={q} onChange={(e) => setQ(e.target.value)} placeholder="업체 찾기" />}
      <div className="vlist">
        {!list.length && <p className="muted small">아직 업체가 없어요. 위에서 추가해 보세요.</p>}
        {list.map((v) => (
          <div key={v.id} className="vrow">
            {edit?.id === v.id ? (
              <>
                <input className="f" autoFocus maxLength={40} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); edit.name.trim() && biz.editVendor(v.id, { name: edit.name.trim() }); setEdit(null) } }} />
                <button type="button" className="ta pri" onClick={() => { edit.name.trim() && biz.editVendor(v.id, { name: edit.name.trim() }); setEdit(null) }}>저장</button>
              </>
            ) : del === v.id ? (
              <>
                <span className="vn">"{v.name}" 지울까요?{used(v.id) ? ` 발주 ${used(v.id)}건은 남고 업체만 비워져요.` : ''}</span>
                <button type="button" className="ta bad" onClick={() => { biz.delVendor(v.id); setDel(null) }}>삭제</button>
                <button type="button" className="ta" onClick={() => setDel(null)}>취소</button>
              </>
            ) : (
              <>
                <span className="vn">{v.name}{used(v.id) > 0 && <small> · 발주 {used(v.id)}건</small>}</span>
                <button type="button" className="ta" onClick={() => setEdit({ id: v.id, name: v.name })}>이름 바꾸기</button>
                {(v.created_by === me.id || isManager) && <button type="button" className="ta" onClick={() => setDel(v.id)}>삭제</button>}
              </>
            )}
          </div>
        ))}
      </div>
      <p className="muted small" style={{ margin: 0 }}>업체는 일정 등록과 발주에서 함께 써요.</p>
    </Modal>
  )
}

// 발주 등록·수정: 업체 - 현장 - 발주내용, 담당자, 납품날짜
export function OrderForm({ me, profiles, biz, order, onClose, onManage }) {
  const [f, setF] = useState(() => order
    ? { vendor_id: order.vendor_id, site: order.site, content: order.content, assignee: order.assignee || '', due: order.due || '' }
    : { vendor_id: null, site: '', content: '', assignee: '', due: plusDays(3) })
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const people = Object.values(profiles).filter((p) => isPerson(p) && DEPTS.some((d) => d.color === p.color)).sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  const sites = [...new Set(biz.orders.filter((o) => !f.vendor_id || o.vendor_id === f.vendor_id).map((o) => o.site))].slice(0, 30)
  return (
    <Modal title={order ? '발주 수정' : '발주 등록'} ok="저장" onClose={onClose} onSubmit={() => {
      if (!f.site.trim() || !f.content.trim() || !f.assignee) return false
      const row = { vendor_id: f.vendor_id || null, site: f.site.trim(), content: f.content.trim(), assignee: f.assignee, due: f.due || null }
      order ? biz.editOrder(order.id, row) : biz.addOrder(row)
    }}>
      <VendorSelect biz={biz} id="ord-vendor" value={f.vendor_id} onChange={(v) => setF((x) => ({ ...x, vendor_id: v }))} onManage={onManage} />
      <label>현장<input id="ord-site" className="f" required maxLength={60} list="ord-sites" value={f.site} onChange={set('site')} placeholder="예: 합천 ○○교" />
        <datalist id="ord-sites">{sites.map((s) => <option key={s} value={s} />)}</datalist></label>
      <label>발주내용<textarea id="ord-content" className="f" required rows={3} maxLength={500} value={f.content} onChange={set('content')} placeholder={'예: 변위계 4개, 케이블 50m\n납품처·연락처도 적어 두면 좋아요'} /></label>
      <div className="row">
        <label>담당자<select id="ord-assignee" className="f" required value={f.assignee} onChange={set('assignee')}>
          <option value="">고르세요</option>
          {DEPTS.map((d) => {
            const ps = people.filter((p) => p.color === d.color)
            return ps.length > 0 && <optgroup key={d.name} label={d.name}>{ps.map((p) => <option key={p.id} value={p.id}>{p.id === me.id ? `${p.name} (나)` : p.name}</option>)}</optgroup>
          })}
        </select></label>
        <label>납품날짜<input id="ord-due" className="f" type="date" value={f.due} onChange={set('due')} /></label>
      </div>
      <p className="muted small" style={{ margin: 0 }}>담당자가 준비를 마치면 [완료]를 눌러요. 큐엠 발주 현황에서 모두 함께 봐요.</p>
    </Modal>
  )
}

// 큐엠 발주 현황: 진행 중은 업체 › 현장별로, 완료는 달별로
export function OrderBook({ me, profiles, biz, isManager, onNew, onEdit, onVendors }) {
  const [seg, setSeg] = useState('open')
  const [mineOnly, setMineOnly] = useState(false)
  const [vf, setVf] = useState('')
  if (!biz.ready) return <div className="obook"><p className="empty pad">발주 현황을 쓰려면 서버 준비(SQL 실행)가 먼저 필요해요.</p></div>
  const pick = (o) => (!mineOnly || o.assignee === me.id || o.created_by === me.id) && (!vf || (o.vendor_id || '') === (vf === '-' ? '' : vf))
  const open = biz.orders.filter((o) => !o.done_at && pick(o)).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'))
  const done = biz.orders.filter((o) => o.done_at && pick(o))
  const vname = (id) => biz.vendorName(id) || '업체 미지정'
  const groups = []
  for (const o of open) {
    const k = vname(o.vendor_id)
    let g = groups.find((x) => x.k === k)
    if (!g) groups.push(g = { k, sites: [] })
    let s = g.sites.find((x) => x.k === o.site)
    if (!s) g.sites.push(s = { k: o.site, items: [] })
    s.items.push(o)
  }
  groups.sort((a, b) => a.k.localeCompare(b.k, 'ko'))
  const canDone = (o) => o.assignee === me.id || o.created_by === me.id || isManager
  const canEdit = (o) => o.created_by === me.id || isManager
  const Item = ({ o }) => {
    const late = !o.done_at && o.due && o.due < today()
    return (
      <div className={`oitem ${o.done_at ? 'done' : ''} ${late ? 'late' : ''} ${o.assignee === me.id && !o.done_at ? 'mine' : ''}`}>
        <div className="oc">{o.content}</div>
        <small>
          {o.done_at ? <>완료 {new Date(o.done_at).getMonth() + 1}/{new Date(o.done_at).getDate()}{o.done_by && ` · ${profiles[o.done_by]?.name ?? ''}`} · </> : null}
          담당 {profiles[o.assignee]?.name ?? '없음'}{o.due && <> · 납품 {md(o.due)} {!o.done_at && <b className={late ? 'bad' : ''}>{dday(o.due)}</b>}</>}
          {o.created_by && o.created_by !== o.assignee && <> · 등록 {profiles[o.created_by]?.name ?? ''}</>}
        </small>
        <span className="tacts">
          {!o.done_at && canDone(o) && <button className="ta pri" onClick={() => biz.doneOrder(o)}>완료</button>}
          {o.done_at && canDone(o) && <button className="ta" onClick={() => biz.doneOrder(o, false)}>되돌리기</button>}
          {canEdit(o) && !o.done_at && <button className="ta" onClick={() => onEdit(o)}>수정</button>}
          {canEdit(o) && <button className="ta" onClick={() => biz.delOrder(o.id)}>삭제</button>}
        </span>
      </div>
    )
  }
  return (
    <div className="obook">
      <div className="obar">
        <div className="seg" role="tablist">
          <button role="tab" aria-selected={seg === 'open'} className={seg === 'open' ? 'on' : ''} onClick={() => setSeg('open')}>진행 중 {open.length}</button>
          <button role="tab" aria-selected={seg === 'done'} className={seg === 'done' ? 'on' : ''} onClick={() => setSeg('done')}>완료 {done.length}</button>
        </div>
        <select className="f osel" value={vf} onChange={(e) => setVf(e.target.value)} aria-label="업체로 거르기">
          <option value="">모든 업체</option>
          {biz.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          <option value="-">업체 미지정</option>
        </select>
        <label className="ochk"><input type="checkbox" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} />내 것만</label>
        <span className="osp" />
        {onVendors && <button className="btn ghost small" onClick={onVendors}>업체 관리</button>}
        <button className="btn small" onClick={onNew}>발주 등록</button>
      </div>
      <div className="olist">
        {seg === 'open' && (groups.length ? groups.map((g) => (
          <section key={g.k} className="ogrp">
            <h3>🏢 {g.k} <small>{g.sites.reduce((a, s) => a + s.items.length, 0)}건</small></h3>
            {g.sites.map((s) => (
              <div key={s.k} className="osite">
                <h4>📍 {s.k}</h4>
                {s.items.map((o) => <Item key={o.id} o={o} />)}
              </div>
            ))}
          </section>
        )) : <p className="empty pad">진행 중인 발주가 없어요. [발주 등록]으로 추가해 보세요.</p>)}
        {seg === 'done' && (done.length ? byMonth(done, (o) => new Date(o.done_at)).map((m) => (
          <section key={m.key} className="ogrp">
            <h3>{m.label} <small>{m.items.length}건</small></h3>
            {m.items.map((o) => (
              <div key={o.id} className="odone">
                <span className="ov">{vname(o.vendor_id)} › {o.site}</span>
                <Item o={o} />
              </div>
            ))}
          </section>
        )) : <p className="empty pad">완료된 발주가 없어요.</p>)}
      </div>
    </div>
  )
}
