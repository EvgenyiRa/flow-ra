const configs=require('../configs/configs.js'),
      redis=require('../services/redis.js'),
      api=require('../services/apiRelay.js').api,//процесс files: методы l2 через main (см. index.js)
      common=require('../services/common.js'),
      http = require('http'),
      { pipeline }=require('node:stream'),
      { decode }=require('msgpackr');
     

module.exports.get=async (req,res)=>{
  let isOk=true;      
  try {
    common.setGetParams(req);
    const id = req?.params?.id,
          //ключ сессии - из cookie (в адресе он попадал в журналы и пересланные ссылки)
          key = common.getFilesKey(req),
          kFile= req?.params?.kfile;
    const typeAccess={
      2:'v',
      3:'a',      
      6:'o'
    };
    //console.log('params',params);
    if ((typeof key==='string') && (key.length<90) 
        && (typeof id==='string') && (id.length<18) 
       ) 
    { 
      const msgId=parseInt(id);
      if (isNaN(msgId)) {
        isOk=false;
        console.log(`no valid msgId`);  
      }      
      else {
        //проверяем пользователя
        const keyEx=await redis.client.exists('usr_'+key);        
        if (keyEx) {
          const msgInfoJSON=await api.chat.getMsgForMedia(msgId,key),
                msgInfo=((Buffer.isBuffer(msgInfoJSON)) || (msgInfoJSON instanceof Uint8Array))?(decode(msgInfoJSON)).data:null;
          if ((typeof msgInfo==='object') && (msgInfo!==null) && (msgInfo.hasOwnProperty('chat_groups_id'))) {                
            //если 6 тип то чекаем ключ файла
            let keyFile;            
            if ((msgInfo.type===6) && (typeof kFile==='string')) {
              try {
                const info=JSON.parse(msgInfo.txt);
                if (Array.isArray(info?.files)) {
                  for (const fileOne of info.files) {
                    if (fileOne?.k===kFile) {
                      keyFile=kFile;
                      break;
                    }  
                  }
                }
              } catch (err) {
                console.log('filesGet bad msg txt json',err?.message);
              }
            }
            else if (msgInfo.type!==6) {
              keyFile=msgInfo.txt; 
            }
            else {
              isOk=false;
              console.log(`no valid params`);
            }
            //ключ файла - только в формате, который выдаёт загрузка (filesSet: цифры времени + hex): из текста сообщения
            //в путь файлового сервера не должно попасть ничего вроде "../" (чтение чужих и любых файлов)
            if ((isOk) && ((typeof keyFile!=='string') || (!/^[0-9a-f]{8,64}$/.test(keyFile)))) {
              isOk=false;
              console.log(`no valid file key`);
            }
            if (isOk) {
              const groupIdBlock=String(msgInfo.chat_groups_id).substring(0,2);
              const targetUrl=`${configs.filesServer}/files/getlong`;
              const reqFS = http.request(targetUrl, {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  //'Path':`${groupIdBlock}/${msgInfo.chat_groups_id}/${typeAccess[msgInfo.type]}/${msgInfo.txt}`
                },
              }, (resFS) => {
                //файла нет (удалён по сроку хранения - files/services/cleanupUserFiles.js) - 404, а не пустой файл
                if (resFS.statusCode!==200) {
                  resFS.resume();
                  if (!res.headersSent) {
                    res.writeHead(404).end();
                  }
                  return;
                }
                res.writeHead(200, {
                  'Content-Type': 'application/octet-stream',
                  "Content-disposition": 'attachment;',
                  //загруженный пользователем файл (svg/html под видом картинки) браузер не должен исполнять
                  'X-Content-Type-Options': 'nosniff'
                });
                pipeline(
                  resFS,
                  res,
                  (error) => {
                    if (error) {
                      console.error(error);
                    }
                  }
                ); 
              });        
              reqFS.on('error', (err) => {
                console.log(err);
                //statusCode до writeHead уже 200 - проверяем, отправлены ли заголовки
                if (!res.headersSent) {
                  res.writeHead(404).end();
                }
                else {
                  res.end();  
                }
              });
              reqFS.write(JSON.stringify({
                'path':`${groupIdBlock}/${msgInfo.chat_groups_id}/${typeAccess[msgInfo.type]}/${keyFile}`
              }))
              reqFS.end();
              req.on('error', (err) => {
                reqFS.destroy();        
              })
            }
          }
          else {
            isOk=false;
            console.log(`no check msg`);  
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
    if (!res.headersSent) {
      res.writeHead(404).end();
    }
  }
}