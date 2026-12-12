const { performance } = require('perf_hooks'),
      lengthDopKey=4,
      configs=require('../configs/configs.js'),
      redis=require('../services/redis.js'),
      api=require('../services/apiRelay.js').api,//процесс files: методы l2 через main (см. index.js)
      randomBytes=require('crypto').randomBytes,
      busboy = require('busboy'),
      http = require('http'),
      { decode }=require('msgpackr'),
      { pipeline }=require('node:stream'),
      MAX_FILE_SIZE_MB=40,
      MAX_FILE_COUNT=2,
      MAX_FILE_SIZE=MAX_FILE_SIZE_MB * 1024 * 1024; // 10 MB;

let fileTypeModulePromise;      
async function getFileTypeModule() {
  if (!fileTypeModulePromise) {
    fileTypeModulePromise = import('file-type');
  }
  return fileTypeModulePromise;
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
        && (req.headers.hasOwnProperty('groupid')) && (req.headers.groupid.length<10)        
       ) 
    { 
      //проверяем пользователя
      const groupid=parseInt(req.headers.groupid);
      if (isNaN(groupid)) {
        console.log(`no valid groupid`);
        isOk=false;  
      }
      else {
        const keyUserRedis='usr_'+req.headers.token;
        const keyEx=await redis.client.exists(keyUserRedis);        
        if (keyEx) {
          //сохраняем инфу в БД, получаем id фото
          const resSet=await api.chat.setPhotoGroup(groupid,req.headers.token),
                resSetInfo=((Buffer.isBuffer(resSet)) || (resSet instanceof Uint8Array))?(decode(resSet)).data:null;
          if (typeof resSetInfo==='number') {
            req.on('error', (err) => {
              console.log(err);       
            });
            const bb = busboy({ 
              headers: req.headers,
              limits: {
                  fileSize: MAX_FILE_SIZE,
                  files: MAX_FILE_COUNT,
              },
              defCharset:'utf8'
            });
            const files=[],
                  namesFiles=new Set();
            let isErr=false,
                photoDeleted=false;
            const targetUrl=`${configs.filesServer}/files/setlong`;
            const filesDel=async ()=>{
              if (photoDeleted) {
                return;
              }
              photoDeleted=true;
              try {
                //удаляем запись фото группы в БД и файлы на файловом сервере
                const resDel=await api.chat.delPhotoGroup(resSetInfo,req.headers.token),
                      resDelInfo=((Buffer.isBuffer(resDel)) || (resDel instanceof Uint8Array))?(decode(resDel)).data:null;
                if (resDelInfo?.ok!==true) {
                  console.log('no del group photo '+resSetInfo);              
                }
              } catch (err) {
                console.error('filesSetPhotoGroup filesDel err',err);
              }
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
              if (namesFiles.has(name)) {
                console.log('Дубль имени файла');
                isErr=true;      
              }
              else {
                namesFiles.add(name);
              }                                          
              const fileKey=String(performance.now()).replace('.','')+randomBytes(lengthDopKey).toString('hex');
              filesState[fileKey]={state:1,isClose:false};//начало обработки
              const filePath=`groupphoto/${groupid}/${((name==='mini')?'mini/':'')+resSetInfo}`;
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
                console.error(err);
              });      
              pipeline(
                file,
                reqFS,
                (error) => {
                  if (error) {
                    console.error(error);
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
              const setMimeByData=async ()=>{
                filesState[fileKey].state=2;//начало распознавания                
                const buffer = Buffer.concat(fileBuffer);  // Создаем один буфер из всех собранных данных
                const fileTypeDetected = await handleFile(buffer);  // Определяем тип файла
                const fileDestroy=async ()=>{
                  //console.error('Не удалось распознать тип файла');
                  isErr=true;
                  /*if (!filesState[fileKey].isClose) {
                    //приводит к неожиданным последствиям 
                    file.destroy();
                  }*/
                }
                if (!fileTypeDetected) {
                  fileDestroy();  
                }
                else {
                  //проверяем соответствие
                  if (!fileTypeDetected.mime.startsWith('image/')) 
                  {
                    fileDestroy();
                  }   
                  else {
                    //console.log('setMime');                    
                    mimeFile=fileTypeDetected.mime;
                  }  
                }
                filesState[fileKey].state=3;//конец распознавания
              }    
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
                  files.push({k:fileKey,m:mimeFile,name});
                }
                else {
                  isErr=true;
                  req.destroy();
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
              console.error('busboy filesSetPhotoGroup error:', err);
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
                  if (!res.headersSent) {               
                    res.writeHead(200).end(String(resSetInfo));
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
            console.log(`no save photo user DB`);       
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