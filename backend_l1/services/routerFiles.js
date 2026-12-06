const filesSet = require('../controllers/filesSet.js'),
      filesGet = require('../controllers/filesGet.js'),
      filesGetPhotoUser = require('../controllers/filesGetPhotoUser.js'),
      filesSetPhotoUser = require('../controllers/filesSetPhotoUser.js'),
      filesGetPhotoGroup = require('../controllers/filesGetPhotoGroup.js'),
      filesSetPhotoGroup = require('../controllers/filesSetPhotoGroup.js');

const routerAuth=(req,res)=>{
  //console.log('req.controller',req.controller);
  if ((req.controller==='set') && (req.method==='POST')) {
    filesSet.post(req,res);
  }
  else if ((req.controller==='get') && (req.method==='GET')) {
    filesGet.get(req,res);
  }
  else if ((req.controller==='getphotouser') && (req.method==='GET')) {
    filesGetPhotoUser.get(req,res);
  }
  else if ((req.controller==='setphotouser') && (req.method==='POST')) {
    filesSetPhotoUser.post(req,res);
  }
  else if ((req.controller==='getphotogroup') && (req.method==='GET')) {
    filesGetPhotoGroup.get(req,res);
  }
  else if ((req.controller==='setphotogroup') && (req.method==='POST')) {
    filesSetPhotoGroup.post(req,res);
  }
  else {
    res.statusCode = 404;
    res.end();
  }
}

module.exports = routerAuth;
