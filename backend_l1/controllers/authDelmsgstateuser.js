const common = require('../services/common'),
      api=require('../services/webSocket.js').api;

module.exports.post=async (req, res)=> {
  const params=await common.getParamsHttp(req,res);
  if ((typeof params?.groupId==='number') && (params.groupId>0) && (params.groupId<=999999999) 
       && (typeof params?.msgId==='number') && (params.msgId>0)
       && (typeof params?.userHash==='string') && (/^[0-9a-f]{128}$/.test(params.userHash)) 
     )
  {
    //уведомление о нескольких сообщениях (пересылка) - "Прочитано" для всех msgIds (проверка - в l2 checkMsgIds)
    const args=[params.groupId, params.msgId, params.userHash];
    if (Array.isArray(params?.msgIds)) {
      args.push(params.msgIds);
    }
    try {
      await api.chat.delMsgsStateUserB1(...args);
      return res.writeHead(200, {
        'Content-Type': 'text/plain',
      }).end('ok');
    } catch (err) {
      console.log('err authDelmsgstateuser',err);
      return res.writeHead(404).end();
    }
  }
  res.writeHead(404).end(); 
}
