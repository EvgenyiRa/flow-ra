const authGetCaptcha = require('../controllers/authGetCaptcha.js'),
      authGen = require('../controllers/authGen.js'),
      authGetpwapubkey = require('../controllers/authGetpwapubkey.js'),
      authGetconfig = require('../controllers/authGetconfig.js'),
      authDelmsgstateuser = require('../controllers/authDelmsgstateuser.js');

const routerAuth=(req,res)=>{
  //console.log('req.controller',req.controller);
  if (req.controller==='get_captcha') {
    authGetCaptcha.post(req,res);
  }
  else if (req.controller==='gen') {
    authGen.post(req,res);
  }
  else if (req.controller==='getpwapubkey') {
    authGetpwapubkey.get(req,res);
  }
  else if (req.controller==='getconfig') {
    authGetconfig.get(req,res);
  }
  else if (req.controller==='delmsgstateuser') {
    authDelmsgstateuser.post(req,res);
  }  
  else {
    res.statusCode = 404;
    res.end();
  }
}

module.exports = routerAuth;
