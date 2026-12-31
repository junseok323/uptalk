import { useFile, peekFile, openable } from './fileurl.js'

// 채팅 파일 링크. onView 가 있으면(큐엠톡 안에서 볼 수 있는 파일) 그걸로 열고, 아니면 브라우저로 연다
export default function FileLink({ url, onView, children, ...rest }) {
  const [src] = useFile(url)
  const click = (e) => {
    if (onView) return onView(e)
    const now = peekFile(url)
    if (now) { e.currentTarget.href = now; return }
    e.preventDefault()
    openable(url).then((u) => window.open(u, '_blank', 'noopener'))
  }
  return <a href={src || '#'} target="_blank" rel="noreferrer" onClick={click} {...rest}>{children}</a>
}
