// 7z·rar·tar 를 읽는 워커. 앞에 libarchive 가 붙어서 self.Libarchive 로 들어온다 (archive.js 가 띄운다)
self.onmessage = async ({ data: { buf, wasm, index, max } }) => {
  try {
    const M = await self.Libarchive({ wasmBinary: wasm, locateFile: (f) => f, print() {}, printErr() {} })
    const u8 = new Uint8Array(buf), ptr = M._malloc(u8.length)
    M.HEAPU8.set(u8, ptr)
    const open = M.cwrap('archive_open', 'number', ['number', 'number', 'string', 'string'])
    const str = (p) => { if (!p) return ''; let e = p; while (M.HEAPU8[e]) e++; const b = M.HEAPU8.slice(p, e); try { return new TextDecoder('utf-8', { fatal: true }).decode(b) } catch { return new TextDecoder('euc-kr').decode(b) } }
    const a = open(ptr, u8.length, null, 'en_US.UTF-8')
    if (!a) throw new Error('open')
    const files = []
    for (let i = 0; i < 20000; i++) {
      const e = M._get_next_entry(a)
      if (!e) break
      if (i === index) {
        const size = Number(M._archive_entry_size(e))
        if (size > max) throw new Error('too big')
        const p = M._get_filedata(a, size)
        if (p <= 0 && size) throw new Error(str(M._archive_error_string(a)) || 'extract')
        const out = M.HEAPU8.slice(p, p + size).buffer
        return self.postMessage({ data: out }, [out])
      }
      if (index < 0 && M._archive_entry_filetype(e) === 32768) files.push({ index: i, path: str(M._archive_entry_pathname_utf8(e)) || str(M._archive_entry_pathname(e)), size: Number(M._archive_entry_size(e)), locked: !!M._archive_entry_is_encrypted(e) })
    }
    if (index >= 0) throw new Error('missing')
    const err = str(M._archive_error_string(a))
    if (!files.length && err) throw new Error(err)
    self.postMessage({ files, locked: M._archive_read_has_encrypted_entries(a) > 0 })
  } catch (e) { self.postMessage({ error: String(e?.message || e) }) }
}
