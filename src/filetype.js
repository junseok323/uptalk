// 사진인지 가리기. 종류(MIME)가 image/ 로 시작해도 사진이 아닌 파일이 있다:
// 안드로이드는 캐드 도면(dwg)을 image/vnd.dwg 로 알려주고, 여러 파일을 섞어 공유하면 image/* 로 오기도 한다.
// 화면에 사진으로 띄울 수 있는 것만 사진으로 보고, 나머지(dwg, dxf, psd, tiff …)는 파일로 다룬다.
const PHOTO_NAME = /\.(jpe?g|jfif|png|gif|webp|bmp|avif|heic|heif|svg|ico)$/i
const PHOTO_TYPE = /^image\/(jpe?g|pjpeg|png|x-png|gif|webp|bmp|x-ms-bmp|avif|hei[cf](-sequence)?|svg\+xml|x-icon|vnd\.microsoft\.icon)$/i
const FILE_NAME = /\.(dwg|dxf|dwf|psd|ai|tiff?|dng|hwpx?|xls[xm]?|docx?|pptx?|pdf|zip|7z|rar|tar|tgz)$/i
export function isPhoto(type, name) {
  if (!type?.startsWith('image/')) return false
  if (PHOTO_NAME.test(name || '')) return true
  return !FILE_NAME.test(name || '') && (PHOTO_TYPE.test(type) || type === 'image/*')
}
// 서버에 적을 종류: 사진이 아닌데 image/ 로 온 것은 보통 파일로 적는다 (예전 버전 화면과 알림도 파일로 보게)
export const saveType = (file) => (!file.type || (file.type.startsWith('image/') && !isPhoto(file.type, file.name)) ? 'application/octet-stream' : file.type)
