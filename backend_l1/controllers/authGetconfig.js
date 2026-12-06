const configs=require('../configs/configs');

//публичные настройки для страницы входа (до авторизации): только флаги интерфейса, без ключей и адресов
module.exports.get=async (req, res)=> {
  return res.writeHead(200, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store'
  }).end(JSON.stringify({
    registrationOff:configs.registrationOff
  }));
}
