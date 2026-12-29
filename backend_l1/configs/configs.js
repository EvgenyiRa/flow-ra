const configs={
  webServerIP: process.env.SERVER_IP || '0.0.0.0',
  webServerPort:process.env.SERVER_PORT || 7777,
  //порт процессов загрузки/скачивания файлов (/files), отдельно от порта вебсокетов/mediasoup (см. index.js)
  webServerFilesPort:+process.env.SERVER_FILES_PORT || 7778,
  //количество процессов загрузки/скачивания файлов
  filesClusterCount:Math.max(1,parseInt(process.env.FILES_CLUSTER_COUNT,10) || 2),
  //порт процесса выгрузок (/export: поток файла из l2 в скачивание браузера), отдельно от main и files (см. index.js);
  //тот же порт - в l2 (env L1_EXPORT_PORT)
  webServerExportPort:+process.env.SERVER_EXPORT_PORT || 7779,
  webClientIP:process.env.CLIENT_IP || '127.0.0.1',
  //дополнительные прокси (через запятую: адрес или начало адресов с точкой на конце, например 172.18.0.1),
  //которым верим в X-Forwarded-For; по умолчанию - loopback и внутренняя сеть CLIENT_IP (см. services/common.js getIP)
  trustedProxies:String(process.env.TRUSTED_PROXY_IPS || '').split(',').map(el=>el.trim()).filter(el=>el!==''),
  app_env:process.env.APPLICATION_ENV || 'prod',
  filesServer:process.env.FILES_SERVER || 'http://127.0.0.1:3778',
  redis:{
    port: process.env.REDISPORT || 6379,
    host: process.env.REDISHOST || 'localhost',
    password:process.env.REDIS_PASSWORD,
    //срок жизни сессии (30 дней по умолчанию), продлевается при активности и переподключении
    ex:Math.max(60,parseInt(process.env.SESSION_TTL_SEC,10) || 2592000)
  },
  auth:{
    countSecondBlock:90,
    maxCountErrAuth:13
  },
  //медиасервер (mediasoup) для видеочата/звонков
  rtc:{
    //адрес, который получат браузеры в ICE-кандидатах: IP хоста в локальной сети (например 192.168.1.10)
    //или внешний IP/домен. Без него клиенты получают 0.0.0.0 и медиа доходит только на самом сервере
    announcedIp:process.env.ANNOUNCED_IP || null,
    listenIp:process.env.RTC_LISTEN_IP || '0.0.0.0',
    //первый порт (udp+tcp) медиапотоков: у каждого воркера mediasoup свой порт RTC_PORT, RTC_PORT+1, ...
    //(все надо пробросить из контейнера: -p 44444-44447:44444-44447/udp -p 44444-44447:44444-44447/tcp, см. run_docker_dev.sh)
    //0 - старый режим (случайный порт из диапазона 40000-49999 на каждый транспорт)
    port:(process.env.RTC_PORT!==undefined)?+process.env.RTC_PORT:44444,
    //количество воркеров mediasoup (процессы mediasoup-worker, каждый загружает одно ядро процессора);
    //комната целиком обслуживается одним воркером, новая комната - на наименее загруженном
    workers:Math.max(1,parseInt(process.env.RTC_WORKERS,10) || 2),
    //RTC_H264_OFF=1 - только VP9/VP8 в звонках и при записи видеосообщений
    h264Off:(String(process.env.RTC_H264_OFF || '').trim()==='1')
  },
  //REGISTRATION_OFF=1 - самостоятельная регистрация на странице входа выключена (/auth/gen setUser отклоняется,
  //ссылка скрыта по /auth/getconfig); пользователей добавляет администратор (forms.admin.users.setUser по вебсокету)
  registrationOff:(String(process.env.REGISTRATION_OFF || '').trim()==='1'),
  pwa:{
    pubKey:process.env.VAPID_PUBLIC_KEY,
    privateKey:process.env.VAPID_PRIVATE_KEY,
    subject:process.env.VAPID_SUBJECT
  }
};
module.exports = configs;
