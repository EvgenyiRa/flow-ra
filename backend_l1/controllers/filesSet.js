'use strict';
const {randomBytes}=require('node:crypto'),
      configs=require('../configs/configs'),
      api=require('../services/apiRelay.js').api,
      {decode}=require('msgpackr'),
      {getFilesKey}=require('../services/common.js'),
      multipart=require('../services/multipart.js');

// Белый список расширений -> MIME-тип
const mimeByExt = {
  // Изображения
  'jpg': 'image/jpeg', 'jpeg': 'image/jpeg', 'png': 'image/png', 'gif': 'image/gif',
  'bmp': 'image/bmp', 'webp': 'image/webp', 'svg': 'image/svg+xml', 'tiff': 'image/tiff',
  'ico': 'image/vnd.microsoft.icon', 'heic': 'image/heic', 'heif': 'image/heif',
  // Видео
  'mp4': 'video/mp4', 'webm': 'video/webm', 'mkv': 'video/x-matroska', 'avi': 'video/x-msvideo',
  'mov': 'video/quicktime', 'flv': 'video/x-flv', 'wmv': 'video/x-ms-wmv', 'mpg': 'video/mpeg',
  'mpeg': 'video/mpeg', 'm4v': 'video/x-m4v', '3gp': 'video/3gpp', 'ogv': 'video/ogg',
  // Аудио
  'mp3': 'audio/mpeg', 'wav': 'audio/wav', 'ogg': 'audio/ogg', 'oga': 'audio/ogg',
  'm4a': 'audio/mp4', 'flac': 'audio/flac', 'aac': 'audio/aac', 'wma': 'audio/x-ms-wma',
  'opus': 'audio/opus',
  // Документы и текст
  'txt': 'text/plain', 'csv': 'text/csv', 'json': 'application/json', 'xml': 'application/xml',
  'md': 'text/markdown', 'log': 'text/plain', 'rtf': 'application/rtf',
  'pdf': 'application/pdf',
  'doc': 'application/msword', 'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'xls': 'application/vnd.ms-excel', 'xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'ppt': 'application/vnd.ms-powerpoint', 'pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'odt': 'application/vnd.oasis.opendocument.text',
  'ods': 'application/vnd.oasis.opendocument.spreadsheet',
  'odp': 'application/vnd.oasis.opendocument.presentation',
  // Архивы
  'zip': 'application/zip', 'rar': 'application/vnd.rar', '7z': 'application/x-7z-compressed',
  'tar': 'application/x-tar', 'gz': 'application/gzip', 'bz2': 'application/x-bzip2'
};

// Явно запрещённые расширения (исполняемые файлы, установщики, файлы реестра/ярлыки Windows)
// проверяются всегда, даже если file-type распознал содержимое файла
const forbiddenExt = {
  'exe':1,'bat':1,'cmd':1,'sh':1,'bash':1,'csh':1,'ksh':1,
  'py':1,'pyc':1,'pyo':1,'jar':1,'msi':1,'dmg':1,'app':1,
  'deb':1,'rpm':1,'bin':1,'dll':1,'so':1,'com':1,'hta':1,
  'inf':1,'js':1,'jse':1,'vbs':1,'vbe':1,'ws':1,'wsf':1,
  'wsc':1,'wsh':1,'ps1':1,'msh':1,'scr':1,'pif':1,
  'reg':1,'lnk':1,'chm':1,'crx':1
};

// Определяет MIME по расширению имени файла
function getMimeByExtension(fileName) {
  if (typeof fileName !== 'string') return null;
  const pointIdx = fileName.lastIndexOf('.');
  if (pointIdx < 0 || pointIdx === fileName.length - 1) return null;
  const ext = fileName.substring(pointIdx + 1).toLowerCase();
  if (forbiddenExt.hasOwnProperty(ext)) return 'forbidden';
  return (Object.hasOwn(mimeByExt,ext))?mimeByExt[ext]:null;
}

const noValid={
  'application/x-msdownload':true,
  'application/x-msdos-program':true,
  'application/x-dosexec':true,
  'application/x-executable':true,
  'application/x-elf':true,
  'application/x-mach-binary':true,
  'application/x-pe':true,
  'application/java-archive':true,
  'application/x-python-code':true,
  'application/x-sh':true,
  'text/x-shellscript':true,
  'application/x-bat':true,
  'application/x-ms-shortcut':true,
  'application/x-ms-installer':true,
  'application/vnd.apple.installer+xml':true,
  'application/x-ms-dos-executable':true,
  //распознаются file-type по содержимому - на случай переименованного файла (расширение разрешённое)
  'application/x-ms-regedit':true,//.reg - импорт в реестр Windows (распознаётся с file-type 22)
  'application/x-deb':true,
  'application/x-rpm':true,
  'application/x-apple-diskimage':true,//.dmg
  'application/vnd.ms-htmlhelp':true,//.chm
  'application/x-google-chrome-extension':true,//.crx
  //.msi отдельно не распознаётся (application/x-cfb - общий формат со старыми .doc/.xls/.ppt) - отсекается по расширению
};

const result=(raw)=>(raw instanceof Uint8Array)?decode(raw).data:null;

module.exports.post=async (req,res)=>{
  const {token,type}=req.headers,
        groupId=Number(req.headers.groupid),
        paths=[];
  try {
    if ((typeof token!=='string') || (!token) || (getFilesKey(req)!==token) || (!Number.isSafeInteger(groupId))
        || (groupId<=0) || (!['a','v','o'].includes(type))
        || (result(await api.chat.checkMember(groupId,token))!==1)) {
      throw new Error('Нет доступа к загрузке');
    }
    const files=await multipart(req,{
      limit:10*1024*1024,
      count:(type==='o')?13:1,
      prepare:(name)=>{
        const ext=getMimeByExtension(name);
        if (ext==='forbidden') {
          throw new Error('Запрещённое расширение');
        }
        const key=randomBytes(16).toString('hex'),
              path=`${String(groupId).slice(0,2)}/${groupId}/${type}/${key}`;
        paths.push(path);
        return {key,path,name,ext};
      },
      validate:({key,name,ext},detected)=>{
        const mime=detected || ext;
        if ((!mime) || (Object.hasOwn(noValid,mime)) ||
            ((type==='v') && (!mime.startsWith('video/'))) ||
            ((type==='a') && (!mime.startsWith('audio/')) && (!mime.startsWith('video/')))) {
          throw new Error('Недопустимый тип вложения');
        }
        return {k:key,t:type,n:name,m:mime};
      }
    });
    //Поле redisKey сохраняем для совместимости с клиентом.
    const redisKey=result(await api.chat.registerUpload(groupId,files,token));
    if ((typeof redisKey!=='string') || (!/^[a-f0-9]{48}$/.test(redisKey))) {
      throw new Error('Не удалось зарегистрировать загрузку');
    }
    paths.length=0;
    res.writeHead(200).end(JSON.stringify({res:'ok',redisKey}));
  } catch (err) {
    console.error('Ошибка загрузки вложения',err.message);
    if (paths.length) {
      try {
        const reply=await fetch(configs.filesServer+'/files/del',{
          method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({path:paths}),signal:AbortSignal.timeout(15000)
        });
        await reply.body?.cancel();
        if (!reply.ok) {
          throw new Error(String(reply.status));
        }
      } catch (e) {
        console.error('Ошибка очистки загрузки',e.message);
      }
    }
    if ((!res.destroyed) && (!res.headersSent)) {
      res.writeHead(400).end();
    }
  }
};
