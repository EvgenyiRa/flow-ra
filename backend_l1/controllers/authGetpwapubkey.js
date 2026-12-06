const configs=require('../configs/configs');

module.exports.get=async (req, res)=> {
  return res.writeHead(200, {
    'Content-Type': 'text/plain',
  }).end(configs.pwa.pubKey);
}
