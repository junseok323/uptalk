// 당번 관리 창 (PC·휴대폰 공용). 경영지원부·관리자는 종류·명단·순서·알림 시각을 바꾸고, 직원은 보기만 한다.
import { DutyDone } from './Points.jsx'
import { useEffect, useState } from 'react'
import { supabase } from './supabase.js'
import { Modal } from './Dialogs.jsx'
import Avatar from './Avatar.jsx'
import { deptOf } from './config.js'
import { WD, addDays, ds, pd, today } from './util.js'
import { DEFAULT_TIMES, dutyOn, isWorkday } from './duty.js'

const enterBlur = (e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }
const md = (s) => { const d = pd(s); return `${d.getMonth() + 1}/${d.getDate()}(${WD[d.getDay()]})` }

// 관리자(007 admins 표) 여부. 표가 없으면 false
export function useIsAdmin(uid) {
  const [admin, setAdmin] = useState(false)
  useEffect(() => {
    if (!uid) return
    supabase.from('admins').select('user_id').eq('user_id', uid).maybeSingle().then(({ data }) => setAdmin(!!data), () => {})
  }, [uid])
  return admin
}

export default function DutyDialog({ me, profiles, duties, canEdit, onChanged, onClose }) {
  const [err, setErr] = useState('')
  const [adding, setAdding] = useState('')
  const T = today()
  const save = async (id, patch) => {
    const { error } = await supabase.from('duty_types').update(patch).eq('id', id)
    if (error) setErr(error.message); else onChanged()
  }
  const addType = async () => {
    const name = adding.trim()
    if (!name) return
    const { error } = await supabase.from('duty_types').insert({ name, emoji: '🧹', sort: (duties?.length || 0) })
    if (error) setErr(error.message); else { setAdding(''); onChanged() }
  }
  const delType = async (t) => {
    if (!confirm(`"${t.name}" 당번을 지울까요?`)) return
    const { error } = await supabase.from('duty_types').delete().eq('id', t.id)
    if (error) setErr(error.message); else onChanged()
  }

  return (
    <Modal title="당번" ok="닫기" hideCancel wide onClose={onClose} onSubmit={() => true}>
      {duties == null && <p className="muted">당번 표가 아직 서버에 없어요. 관리자가 서버 설정(009)을 적용하면 쓸 수 있어요.</p>}
      {err && <p className="note">{err.includes('row-level') ? '경영지원부·관리자만 바꿀 수 있어요.' : err}</p>}
      {(duties || []).map((t) => (
        <DutyCard key={t.id} t={t} me={me} profiles={profiles} canEdit={canEdit} T={T}
          onSave={(patch) => save(t.id, patch)} onDelete={() => delType(t)} />
      ))}
      {duties && !duties.length && <p className="muted">아직 당번이 없어요.</p>}
      {canEdit && duties && (
        <div className="duty-add">
          <input className="f" placeholder="새 당번 이름 (예: 탕비실 정리)" maxLength={20} value={adding}
            onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addType() } }} />
          <button type="button" className="btn ghost" onClick={addType} disabled={!adding.trim()}>당번 추가</button>
        </div>
      )}
      {!canEdit && duties && <p className="muted small">당번 명단은 경영지원부·관리자가 바꿀 수 있어요.</p>}
    </Modal>
  )
}

function DutyCard({ t, me, profiles, canEdit, T, onSave, onDelete }) {
  const [pick, setPick] = useState('')
  const [name, setName] = useState(t.name)
  const [emoji, setEmoji] = useState(t.emoji)
  useEffect(() => { setName(t.name); setEmoji(t.emoji) }, [t.name, t.emoji])
  const list = t.members || []
  const times = t.times?.length ? t.times : DEFAULT_TIMES
  const now = dutyOn(t, T)
  const nowIdx = now ? list.indexOf(now) : -1
  // 앞으로 5일(평일) 순서
  const ahead = []
  for (let d = pd(T), i = 0; i < 30 && ahead.length < 5; i++, d = addDays(d, 1)) if (isWorkday(ds(d))) ahead.push([ds(d), dutyOn(t, ds(d))])

  // 명단을 바꿔도 오늘 당번은 그대로 두도록 시작점을 오늘로 다시 잡는다
  const setMembers = (next, todayId = now) => {
    const idx = todayId && next.includes(todayId) ? next.indexOf(todayId) : Math.min(Math.max(nowIdx, 0), Math.max(next.length - 1, 0))
    onSave({ members: next, start_date: T, start_index: idx })
  }
  const move = (i, dir) => {
    const next = [...list]
    const j = i + dir
    if (j < 0 || j >= next.length) return
    ;[next[i], next[j]] = [next[j], next[i]]
    setMembers(next)
  }
  const remove = (id) => setMembers(list.filter((x) => x !== id), now === id ? null : now)
  const add = (id) => { if (id && !list.includes(id)) setMembers([...list, id]); setPick('') }
  const setTime = (i, v) => { const n = [...times]; n[i] = v; onSave({ times: n.filter(Boolean).sort() }) }
  const people = Object.values(profiles).filter((p) => deptOf(p) && !list.includes(p.id)).sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  const nm = (id) => profiles[id]?.name || '(나간 사람)'

  return (
    <section className="duty">
      <div className="duty-h">
        {canEdit ? <>
          <input className="f emo" value={emoji} maxLength={4} aria-label="아이콘" onChange={(e) => setEmoji(e.target.value)} onKeyDown={enterBlur} onBlur={() => emoji.trim() && emoji !== t.emoji && onSave({ emoji: emoji.trim() })} />
          <input className="f" value={name} maxLength={20} aria-label="당번 이름" onChange={(e) => setName(e.target.value)} onKeyDown={enterBlur} onBlur={() => name.trim() && name !== t.name && onSave({ name: name.trim() })} />
          <button type="button" className="btn small danger" onClick={onDelete}>삭제</button>
        </> : <b>{t.emoji} {t.name}</b>}
      </div>
      <p className="duty-today">
        오늘 당번: {now ? <b className={now === me.id ? 'mine' : ''}>{nm(now)}{now === me.id ? ' (나)' : ''}</b> : <span className="muted">{list.length ? '없음 (주말·공휴일)' : '명단이 비어 있어요'}</span>}
      </p>
      <DutyDone t={t} me={me} />
      {list.length > 0 && <p className="muted small duty-ahead">{ahead.map(([d, id]) => `${md(d)} ${id ? nm(id) : '-'}`).join(' · ')}</p>}

      <div className="duty-opts">
        <label>돌아가는 방식
          {canEdit ? (
            <select className="f" value={t.cycle} onChange={(e) => onSave({ cycle: e.target.value, start_date: T, start_index: Math.max(nowIdx, 0) })}>
              <option value="day">하루씩 (평일)</option>
              <option value="week">일주일씩</option>
            </select>
          ) : <span>{t.cycle === 'week' ? '일주일씩' : '하루씩 (평일)'}</span>}
        </label>
        <label>알림 시각
          <span className="duty-times">
            {times.map((x, i) => canEdit
              ? <input key={i + x} type="time" className="f" defaultValue={x} onKeyDown={enterBlur} onBlur={(e) => e.target.value !== x && setTime(i, e.target.value)} />
              : <span key={i}>{x}</span>)}
            {canEdit && times.length < 6 && <button type="button" className="btn small ghost" onClick={() => onSave({ times: [...times, '15:00'].sort() })}>+</button>}
            {canEdit && times.length > 1 && <button type="button" className="btn small ghost" onClick={() => onSave({ times: times.slice(0, -1) })} aria-label="마지막 시각 빼기">−</button>}
          </span>
        </label>
      </div>

      <ol className="duty-list">
        {list.map((id, i) => {
          const p = profiles[id]
          return (
            <li key={id} className={id === now ? 'on' : ''}>
              <Avatar p={p} small /><span className="nm">{nm(id)}{id === me.id ? ' (나)' : ''}</span>
              {id === now && <em>오늘</em>}
              {canEdit && <span className="dacts">
                {id !== now && <button type="button" className="btn small ghost" onClick={() => setMembers(list, id)} title="오늘부터 이 사람 순서로">오늘 당번</button>}
                <button type="button" className="ib" onClick={() => move(i, -1)} disabled={!i} aria-label="위로">↑</button>
                <button type="button" className="ib" onClick={() => move(i, 1)} disabled={i === list.length - 1} aria-label="아래로">↓</button>
                <button type="button" className="ib" onClick={() => remove(id)} aria-label={`${nm(id)} 빼기`}>×</button>
              </span>}
            </li>
          )
        })}
      </ol>
      {canEdit && (
        <select className="f" value={pick} onChange={(e) => add(e.target.value)} aria-label="명단에 사람 추가">
          <option value="">+ 이름 추가</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name} · {deptOf(p)?.name}</option>)}
        </select>
      )}
    </section>
  )
}
