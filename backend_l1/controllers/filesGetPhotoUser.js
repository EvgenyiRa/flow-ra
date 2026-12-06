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
          //ключ сессии - из cookie (в адресе он попадал в журналы и пересланные ссылки)
          key = common.getFilesKey(req),
          m = req?.params?.m;
    if ((typeof key==='string') && (key.length<90) 
        && (!isNaN(id)) 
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
          const checkAccess=await api.chat.checkAccessPhoto(id,key),
                checkAccessInfo=(decode(checkAccess)).data;
          if (typeof checkAccessInfo?.user_id==='number') {                                       
            const targetUrl=`${configs.filesServer}/files/getlong`;
            const reqFS = http.request(targetUrl, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                //'Path':`${groupIdBlock}/${msgInfo.chat_groups_id}/${typeAccess[msgInfo.type]}/${msgInfo.txt}`
              },
            }, (resFS) => {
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
            });        
            reqFS.on('error', (err) => {
              console.log(err);              
              if (res.statusCode!==200) {
                res.writeHead(404).end();
              }
              else {
                res.end();  
              }
            });
            reqFS.write(JSON.stringify({
              'path':`userphoto/${checkAccessInfo?.user_id}/${((+m===1)?'mini/':'')+id}`
            }))
            reqFS.end();
            req.on('error', (err) => {
              reqFS.destroy();        
            })            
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
    res.writeHead(404).end();
  }
}