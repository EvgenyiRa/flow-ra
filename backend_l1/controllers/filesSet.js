const { performance } = require('perf_hooks'),
      lengthDopKey=4,
      configs=require('../configs/configs'),
      redis=require('../services/redis.js'),
      api=require('../services/apiRelay.js').api,//процесс files: методы l2 через main (см. index.js)
      randomBytes=require('crypto').randomBytes,
      busboy = require('busboy'),
      http = require('node:http'),
      { decode }=require('msgpackr'),
      { pipeline }=require('node:stream'),
      MAX_FILE_SIZE_MB=10,
      MAX_FILE_COUNT=13,
      MAX_FILE_SIZE=MAX_FILE_SIZE_MB * 1024 * 1024; // 10 MB;

let fileTypeModulePromise;      
async function getFileTypeModule() {
  if (!fileTypeModulePromise) {
    fileTypeModulePromise = import('file-type');
  }
  return fileTypeModulePromise;
}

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
  return mimeByExt[ext] || null;
}

async function handleFile(buffer) {  
  try {
    const { fileTypeFromBuffer } = await getFileTypeModule();
    const fileTypeResult = await fileTypeFromBuffer(buffer);
    // Теперь вы можете использовать fileTypeResult
    //console.log('File type:', fileTypeResult);
    return fileTypeResult;
  } catch (error) {
    console.error('Error importing file-type:', error);
    return undefined;
  }
}    
     

module.exports.post=async (req,res)=>{
  let isOk=true;      
  try {
    //common.setGetParams(req);
    //console.log('req.params',req.params);
    /*const headers=req.headers;
    console.log(headers);*/    
    if (/*(Object.keys(req.params).length===2) &&*/ 
        (req.headers.hasOwnProperty('token')) && (req.headers.token.length<90) 
        && (req.headers.hasOwnProperty('groupid')) 
        && (req.headers.hasOwnProperty('type'))
       ) 
    { 
      const groupId=parseInt(req.headers.groupid),
            type=req.headers.type,
            typeAccess={
              v:true,
              a:true,
              o:true
            };
      if ((isNaN(groupId)) || (!typeAccess.hasOwnProperty(type))) {
        console.log(`no valid params`);
        isOk=false;
      }
      else {
        //проверяем пользователя
        const keyEx=await redis.client.exists('usr_'+req.headers.token);        
        if (keyEx) {
          const checkJSON=await api.chat.checkMember(groupId,req.headers.token),
                check=((Buffer.isBuffer(checkJSON)) || (checkJSON instanceof Uint8Array))?(decode(checkJSON)).data:null;
          if ((typeof check==='number') && (check===1)) {
            req.on('error', (err) => {
              console.log(err);       
            });
            const bb = busboy({ 
              headers: req.headers,
              limits: {
                  fileSize: MAX_FILE_SIZE,
                  files: ((type==='v') || (type==='a'))?1:MAX_FILE_COUNT,
              },
              defCharset:'utf8'
            });
            const files=[],
                  allFileKeys=new Set(),
                  deletedFileKeys=new Set(),
                  namesFiles=new Set();
            let isErr=false;
            const groupIdBlock=String(groupId).substring(0,2);
            const targetUrl=`${configs.filesServer}/files/setlong`;
            const fileDelOne=async (keyIn)=>{
              if (deletedFileKeys.has(keyIn)) {
                return;
              }
              deletedFileKeys.add(keyIn);
              const filePath=`${groupIdBlock}/${groupId}/${type}/${keyIn}`;
              try {
                //удаляем файл (сервис files принимает POST /files/del)
                await fetch(
                  `${configs.filesServer}/files/del`, 
                  {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({path:filePath}),
                    signal: AbortSignal.timeout(15000)
                  }
                );
              } catch (err) {
                console.error('filesSet fileDelOne err',err?.message || err);
              }
            };
            const filesDel=async ()=>{
              //удаляем все начатые и отправленные файлы (включая отклонённые по MIME/лимиту)
              await Promise.all([...allFileKeys].map((k)=>fileDelOne(k)));
            };
            const awaitDetected=(keyIn)=>{
              return new Promise((resolve) => {
                const getTimeout=()=>{
                  setTimeout(()=>{
                    const stateOne=filesState[keyIn]?.state;
                    if ((stateOne===3) || (isErr)) {
                      resolve(true);  
                    }
                    else {
                      getTimeout();  
                    }
                  },250);
                };
                getTimeout();
              });
            };
            const filesState={};//распознавание мим-типа работает асинхронно, 
            //поэтому к концу обработки файлов они могут быть еще не распознаны, поэтому ведем по ним состояния
            bb.on('file', (name, file, info) => {
              try {
                name=decodeURIComponent(name);
              } catch (err) {
                console.log('Некорректное имя файла URI',err?.message);
                isErr=true;
                name=String(name || '');
              }
              if (namesFiles.has(name)) {
                console.log('Дубль имени файла');
                isErr=true;
              }
              else {
                namesFiles.add(name);
              }                                          
              const fileKey=String(performance.now()).replace('.','')+randomBytes(lengthDopKey).toString('hex');
              allFileKeys.add(fileKey);
              filesState[fileKey]={state:1,isClose:false,name};//начало обработки
              const filePath=`${groupIdBlock}/${groupId}/${type}/${fileKey}`;
              const reqFS = http.request(targetUrl, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/octet-stream',
                  'Path':filePath
                },
              }, (resFS) => {
                if (resFS.statusCode!==200) {
                  isErr=true;
                }
                resFS.resume();
              });
            
              reqFS.on('error', (err) => {
                isErr=true;
                if (err?.message !== 'socket hang up' && err?.code !== 'ECONNRESET') {
                  console.log('Ошибка при отправке на файловый сервер:', err);
                }
              });      
              pipeline(
                file,
                reqFS,
                (error) => {
                  if (error) {
                    if (error?.message !== 'socket hang up' && error?.code !== 'ECONNRESET') {
                      console.log(error);
                    }
                  }
                }
              );                                          
              file.on('limit', () => {
                  isErr=true;
                  reqFS.destroy();
                  console.error(`Превышен максимально допустимый размер файла ${MAX_FILE_SIZE_MB} МБ (${name})`);
              });
              
              let totalSize = 0,  // Переменная для хранения общего размера данных
                  mimeFile;
              const fileBuffer=[];
              
              const setMimeByData = async () => {
                filesState[fileKey].state = 2; // начало распознавания
                //запрещённое расширение - отказ сразу, содержимое не разбираем:
                //распознанные по сигнатуре .deb/.rpm/.dmg и т.п. раньше проходили мимо этой проверки
                const extMime=getMimeByExtension(filesState[fileKey].name);
                if (extMime==='forbidden') {
                  isErr = true;
                  filesState[fileKey].state = 3;
                  return;
                }
                const buffer = Buffer.concat(fileBuffer);
                const fileTypeDetected = await handleFile(buffer);
                let detectedMime = null;
                if (fileTypeDetected && fileTypeDetected?.mime) {
                  // file-type успешно определил тип по сигнатуре
                  detectedMime = fileTypeDetected.mime;
                } else {
                  // Сигнатуры нет (текстовые файлы) — определяем по расширению
                  if (extMime) {
                    detectedMime = extMime;
                  } else {
                    // Расширение неизвестное — отказ
                    isErr = true;
                    filesState[fileKey].state = 3;
                    return;
                  }
                }
                // Проверка соответствия ожидаемому типу (v/a/o)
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
                }
                if (
                  ((type === 'v') && (!detectedMime.startsWith('video/'))) ||
                  ((type === 'a') && (!detectedMime.startsWith('audio/')) && (!detectedMime.startsWith('video/'))) ||
                  (noValid.hasOwnProperty(detectedMime))
                ) {
                  isErr = true;
                } else {
                  mimeFile = detectedMime;
                }

                filesState[fileKey].state = 3; // конец распознавания
              };
   
              file.on('data', (chunk) => {
                if (filesState[fileKey].state===1) {
                  fileBuffer.push(chunk);  // Добавляем новый фрагмент в массив
                  // Обновляем общий размер
                  totalSize += chunk.length;
                  if (totalSize > 4100) {
                    // Если общий размер превышает 4100 байтов (1 КБ)                                    
                    setMimeByData();
                  }
                }
              });
              
              file.on('end', () => {
                                 
              });

              file.on('close',async () => {
                //console.log('close');
                filesState[fileKey].isClose=true;
                if ((filesState[fileKey].state===1) && (!isErr)) {
                  await setMimeByData();
                }
                //распознавание может не успеть к закрытию сработать, ждем окончания распознавания
                else if ((filesState[fileKey].state===2) && (!isErr)) {
                  //ждем ошибки или удачного распознавания
                  await awaitDetected(fileKey);
                }
                if ((mimeFile!==undefined) && (!isErr)) {
                  files.push({k:fileKey,t:type,n:name,m:mimeFile});
                }
                else {
                  isErr=true;
                  //req.destroy();
                  reqFS.destroy();
                  filesDel();
                  /*//все равно пытаемся удалить файл на файлов сервер уже мог передаться признак окончания потока
                  fileDelOne(fileKey)
                  при тестировании это надо проверить*/
                  if (!res.writableEnded) {
                    res.writeHead(404).end();
                  } 
                }
              });

              file.on('error', (err) => {
                console.error(err);              
                //reqFS.destroy();
                isErr=true;
              });               
            });
            bb.on('filesLimit', () => {
              console.error('File count limit exceeded');
              isErr=true;
              filesDel();
              if (!res.headersSent) {
                res.writeHead(404).end();
              }
            });
            bb.on('error', (err) => {
              console.error('busboy filesSet error:', err);
              isErr=true;
              filesDel();
              if (!res.headersSent) {
                res.writeHead(404).end();
              }
            });
            bb.on('finish',async () => {
              if (!isErr) {
                //смотрим чтобы у всех файлов было закончено распознавание мим-типа                
                for (const key in filesState) {
                  const stateOne=filesState[key].state;
                  if (stateOne!==3) {                    
                    await awaitDetected(key);
                  }
                }
                if ((!isErr) && (files.length>0)) {                
                  const redisKey=performance.now()+randomBytes(lengthDopKey).toString('hex'),
                        redisKeyFull=`files_${redisKey}`;            
                  const resMsg=JSON.stringify({res:`ok`,redisKey});
                  await redis.client.set(redisKeyFull,JSON.stringify(files),{EX : 40});
                  //через 30 секунд проверяем наличие ключа: если сообщение не было отправлено (ключ не удалён в setMsgTxt), удаляем файлы
                  setTimeout(async ()=>{
                    try {
                      const keyExist=await redis.client.exists(redisKeyFull);
                      if (keyExist) {
                        await filesDel();
                      }
                    } catch (err) {
                      console.error('filesSet cleanup timer err',err);
                    }
                  },30000);
                  if (!res.headersSent) {
                    res.writeHead(200).end(resMsg);
                  }
                  return;
                }
              }
              await filesDel();
              if (!res.headersSent) {
                res.writeHead(404).end();
              }
            });
            req.pipe(bb);
          }
          else {
            console.log(`no check group`);
            isOk=false;  
          }
        }   
        else {
          console.log(`no valid token`);       
          isOk=false; 
        }
      }
    }
    else {
      console.log(`no valid params`);
      isOk=false;  
    }
  } catch (err) {
    console.error(err);
    isOk=false;      
  }
  if (!isOk) {
    if (!res.writableEnded) {
      res.writeHead(404).end();
    }
  }
}