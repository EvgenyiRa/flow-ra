//Выгрузка переписки (форма администрирования): поток файла из l2 в скачивание браузера. Только процесс export
//(index.js, свой порт configs.webServerExportPort, маршрут /export - services/routerExport.js): долгие потоки не нагружают
//main (вебсокеты, звонки) и files; POST и GET стыкуются в памяти этого единственного процесса.
//1) l2 (backend_l2/services/exportMsgsWorker.js) открывает POST /export/push: ключ - заголовок X-Export-Key, разовый билет
//   exportTicket_<ключ> {userId,fileName,fileNameAscii,gzip} в redis кладёт метод l2 forms.admin.users.exportMsgs.
//   Тело не читается: ответ "ready\n", POST ждёт браузер не дольше waitGetMs.
//2) браузер проверяет HEAD /export/get?key=<ключ> (204 + X-Export-Ready, ссылку не расходует) и скачивает
//   GET /export/get?key=<ключ> (ссылка разовая): ответ "go\n" в POST - l2 начинает передавать файл,
//   тело POST идёт в ответ браузеру через pipeline (обратное давление: медленный браузер притормаживает выборку из БД).
//   Готово - "done\n" в POST. Обрыв любой стороны обрывает и другую: незавершённый ответ браузер покажет как сбой
//   скачивания, а не как готовый обрезанный файл; l2 прекращает запросы к БД
const {pipeline}=require('stream'),
      common=require('../services/common.js'),
      redis=require('../services/redis.js');

//ключ - 24 случайных байта (hex); ожидание браузера; одновременно ожидающих выгрузок
const reKey=/^[0-9a-f]{48}$/,
      waitGetMs=60000,
      maxPending=50;

//ключ -> {req, res (POST от l2), meta (билет), timer}
const pending=new Map();

//завершение POST от l2 строкой управления, затем закрытие соединения (тело больше не нужно)
const endPush=(entry,line)=>{
  try {
    if (!entry.res.writableEnded) {
      entry.res.end(line+'\n',()=>entry.req.destroy());
      return;
    }
  } catch (err) {
    console.error('exportFile endPush',err);
  }
  entry.req.destroy();
}

//имя файла: filename - запасное ASCII, filename* - UTF-8 (RFC 6266)
const contentDisposition=(meta)=>{
  const ascii=String(meta.fileNameAscii || 'export.csv').replace(/[^\x20-\x7e]|["\\;]/g,'_'),
        utf=String(meta.fileName || ascii).replace(/[\x00-\x1f\x7f]/g,'_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(utf).replace(/['()*]/g,(c)=>'%'+c.charCodeAt(0).toString(16).toUpperCase())}`;
}

//POST /export/push - только l2 (напрямую из внутренней сети) с действующим билетом
module.exports.push=async (req,res)=>{
  const deny=(code)=>{
    if (!res.headersSent) {
      res.writeHead(code,{'Connection':'close'});
    }
    res.end(()=>req.destroy());
  };
  try {
    if ((req.method!=='POST') || (!common.isGatewayPeer(req))) {
      return deny(404);
    }
    const key=String(req.headers['x-export-key'] || '');
    if ((!reKey.test(key)) || (pending.has(key)) || (pending.size>=maxPending)) {
      return deny(403);
    }
    req.pause();
    //билет разовый: читаем и удаляем одной транзакцией
    const [ticket]=await redis.client.multi().get(`exportTicket_${key}`).del(`exportTicket_${key}`).exec();
    let meta=null;
    try {
      meta=JSON.parse(ticket);
    } catch (err) {
      meta=null;
    }
    if ((meta===null) || (typeof meta!=='object') || (typeof meta.fileName!=='string')) {
      return deny(403);
    }
    if ((req.destroyed) || (res.destroyed)) {
      return;
    }
    const entry={req,res,meta,timer:null};
    entry.timer=setTimeout(()=>{
      if (pending.get(key)===entry) {
        pending.delete(key);
        console.log(`Выгрузка ${meta.fileNameAscii}: браузер не начал скачивание`);
        endPush(entry,'timeout');
      }
    },waitGetMs);
    //l2 оборвал соединение до скачивания
    res.on('close',()=>{
      if (pending.get(key)===entry) {
        pending.delete(key);
        clearTimeout(entry.timer);
      }
    });
    pending.set(key,entry);
    res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});
    res.write('ready\n');
  } catch (err) {
    console.error('exportFile.push',err);
    deny(500);
  }
}

//GET /export/get?key=... - скачивание браузером (разовая ссылка, которую получил только запросивший выгрузку администратор)
module.exports.get=(req,res)=>{
  try {
    const key=new URL(req.url,'http://l1').searchParams.get('key') || '',
          entry=(reKey.test(key))?pending.get(key):undefined;
    //проверка браузером перед скачиванием (ссылку не расходует): ответ именно процесса export, а не страница приложения -
    //прокси без location /export/get отдал бы вместо CSV страницу (index.html)
    if ((req.method==='HEAD') && (!!entry)) {
      res.writeHead(204,{'X-Export-Ready':'1','Cache-Control':'no-store'});
      res.end();
      return;
    }
    if ((req.method!=='GET') || (!entry)) {
      res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});
      //страница браузера (ссылку открыли повторно/устаревшую): перевести на фронтенде нельзя - текст на всех языках интерфейса
      res.end('Файл недоступен: ссылка устарела или уже использована\nFile unavailable: the link has expired or has already been used\n文件不可用：链接已过期或已被使用');
      return;
    }
    pending.delete(key);
    clearTimeout(entry.timer);
    const headers={
      'Content-Type':'text/csv; charset=utf-8',
      'Content-Disposition':contentDisposition(entry.meta),
      'Cache-Control':'no-store',
      'X-Content-Type-Options':'nosniff'
    };
    if (entry.meta.gzip!==false) {
      //сжатие при передаче: браузер распаковывает и сохраняет обычный CSV
      headers['Content-Encoding']='gzip';
    }
    res.writeHead(200,headers);
    entry.res.write('go\n');
    console.log(`Выгрузка ${entry.meta.fileNameAscii} (пользователь ${entry.meta.userId}): скачивание началось`);
    pipeline(entry.req,res,(err)=>{
      if (err) {
        //pipeline уже закрыл обе стороны
        console.log(`Выгрузка ${entry.meta.fileNameAscii}: прервана (${err.code || err.message})`);
        endPush(entry,'abort');
        res.destroy();
      }
      else {
        console.log(`Выгрузка ${entry.meta.fileNameAscii}: передана`);
        if (!entry.res.writableEnded) {
          entry.res.end('done\n');
        }
      }
    });
  } catch (err) {
    console.error('exportFile.get',err);
    if (!res.headersSent) {
      res.writeHead(404);
    }
    res.end();
  }
}
