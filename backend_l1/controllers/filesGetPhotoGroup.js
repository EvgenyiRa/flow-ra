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
    const id = parseInt(req?.params?.id),
          groupid = parseInt(req?.params?.groupid),
          //ключ сессии - из cookie (в адресе он попадал в журналы и пересланные ссылки)
          key = common.getFilesKey(req),
          m = req?.params?.m;
    if ((typeof key==='string') && (key.length<90) 
        && (!isNaN(id)) && (!isNaN(groupid))
       ) 
    { 
      const idNum=parseInt(id);
      if (isNaN(idNum)) {
        isOk=false;
        console.log(`no valid id`);  
      }      
      else {
        //проверяем пользователя
        const keyEx=await redis.client.exists('usr_'+key);        
        if (keyEx) {
          //проверяем существование группы, доступ к ней и принадлежность фото группе
          const checkGroupExists=await api.chat.getGroupExists(groupid,key,id),
                checkGroupExistsInfo=((Buffer.isBuffer(checkGroupExists)) || (checkGroupExists instanceof Uint8Array))?(decode(checkGroupExists)).data:null;
          if (checkGroupExistsInfo?.ex!==true) {
            isOk=false;
          }
          else {                                                      
            const targetUrl=`${configs.filesServer}/files/getlong`;
            const reqFS = http.request(targetUrl, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                //'Path':`${groupIdBlock}/${msgInfo.chat_groups_id}/${typeAccess[msgInfo.type]}/${msgInfo.txt}`
              },
            }, (resFS) => {
              if (!res.headersSent) {
                if (resFS.statusCode===200) {
                  res.writeHead(200, {
                    'Content-Type': 'application/octet-stream',
                    "Content-disposition": 'attachment;',
                    'X-Content-Type-Options': 'nosniff'
                  });
                  //resFS.pipe(res);
                  pipeline(
                    resFS,
                    res,
                    (error) => {
                      if (error) {
                        console.error(error);
                      }
                    }
                  );
                }
                else {
                  resFS.resume();
                  res.writeHead(404).end();  
                }  
              }
              else {
                resFS.resume();
              }
            });        
            reqFS.on('error', (err) => {
              console.log(err);              
              if (!res.headersSent) {
                res.writeHead(404).end();
              }
              else {
                res.end();  
              }
            });
            reqFS.write(JSON.stringify({
              'path':`groupphoto/${groupid}/${((+m===1)?'mini/':'')+id}`
            }))
            reqFS.end();
            req.on('error', (err) => {
              reqFS.destroy();        
            })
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