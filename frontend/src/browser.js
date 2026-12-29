// В режиме настольного сайта iPad сообщает Macintosh в User-Agent.
const ua=navigator.userAgent;
export const isAppleMobile=(/iPhone|iPad|iPod/.test(ua)) ||
  ((/Macintosh/.test(ua)) && (navigator.maxTouchPoints>1));

// Safari в отдельном окне с домашнего экрана может не указывать Safari в User-Agent.
export const isSafari=((isAppleMobile) || (/Macintosh/.test(ua))) &&
  ((/Version\/.*Safari\//.test(ua)) || (navigator.standalone===true)) &&
  (!/Chrome|Chromium|CriOS|FxiOS|Edg|OPiOS/.test(ua));
