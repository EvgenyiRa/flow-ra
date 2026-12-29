//целое >=0 из переменной окружения, иначе значение по умолчанию
const envInt=(name,def)=>{
  const v=String(process.env[name] ?? '').trim();
  return (/^\d+$/.test(v))?+v:def;
};
const configs={
  timeZone:process.env.TIME_ZONE || 'Europe/Moscow',
  hostName:process.env.HOST_NAME || 'flow-ra.com',
  microName:'common',
  l1Address:process.env.L1_ADDRESS,
  webServerPort:process.env.L1_ADDRESS_PORT || 7777,
  //порт процесса выгрузок l1 (роль export, SERVER_EXPORT_PORT в l1): поток CSV переписки (forms.admin.users.exportMsgs)
  l1ExportPort:+process.env.L1_EXPORT_PORT || 7779,
  webServerIp: process.env.L1_ADDRESS || ['127.0.0.1'],
  filesServer:process.env.FILES_SERVER || 'http://files:3778',  
  webServerHost:[],
  app_env:process.env.APPLICATION_ENV || 'prod',
  nslookupMode:process.env.NSLOOKUP_MODE || 0,
  //макс. кол-во групп и каналов (в сумме), созданных одним пользователем; 0 - без ограничения
  maxGroupsPerUser:envInt('MAX_GROUPS_PER_USER',10),
  redis:{
    port: process.env.REDISPORT || 6379,
    host: process.env.REDISHOST || '127.0.0.1',
    password:process.env.REDIS_PASSWORD,
    //срок жизни сессии (30 дней по умолчанию), продлевается при активности и переподключении
    ex:Math.max(60,envInt('SESSION_TTL_SEC',2592000))
  },
  database:{
    pool: {
      host: process.env.PG_HOST || 'localhost',
      port: +process.env.PG_PORT || 5432,
      user: process.env.PG_USER || 'user',
      password: process.env.PG_PWD || 'pwd',
      database: process.env.PG_DB || 'db_name',    
      max: Math.max(1,envInt('PG_POOL_MAX',40)),
      idleTimeoutMillis: envInt('PG_POOL_IDLE_TIMEOUT_MS',300000),
      connectionTimeoutMillis: 10000,
    },
    dbtype:'pg'
  },
  email:{
    host: process.env.EMAIL_HOST  || "host",
    port: process.env.EMAIL_PORT  || 25,
    secure: false, // true for 465, false for other ports
    pool:true,
    auth: {
      user: process.env.EMAIL_USER || 'user',
      pass: process.env.EMAIL_PASS || 'pwd'
    },
    toForMsgSensors:process.env.EMAIL_USER || 'mail@domen.com'
  },
  //вход по корпоративным учетным записям (forApi/authLdap.js): только при LDAP_RUN=1 и заданных LDAP_URL, LDAP_DOMAIN,
  //LDAP_URL_ATTR (база поиска, например DC=corp,DC=local); учетная запись сервиса - необязательна
  ldap:{
    run: ((+process.env?.LDAP_RUN || 0)===1),
    url: process.env.LDAP_URL,
    domain: process.env.LDAP_DOMAIN,
    attr: process.env.LDAP_URL_ATTR,
    servicesAccount:{
      login: process.env.LDAP_SA_LOGIN,
      pass: process.env.LDAP_SA_PASS
    }
  }
};
module.exports = configs;
