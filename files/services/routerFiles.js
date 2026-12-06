const express = require('express');
const routerFiles = new express.Router();
const filesGet = require('../controllers/filesGet.js');
const filesGetLong = require('../controllers/filesGetLong');
const filesSetLong = require('../controllers/filesSetLong');
const filesSet = require('../controllers/filesSet.js');
const filesDel = require('../controllers/filesDel.js');
const filesRename = require('../controllers/filesRename.js');
const filesState = require('../controllers/filesState.js');

routerFiles.route('/get')
  .post(filesGet.post);

routerFiles.route('/getlong')
  .post(filesGetLong.post); 
  
routerFiles.route('/setlong')
  .post(filesSetLong.post);   

routerFiles.route('/set')
  .post(filesSet.post);

routerFiles.route('/del')
  .post(filesDel.post);

routerFiles.route('/rename')
  .post(filesRename.post);

routerFiles.route('/state')
  .post(filesState.post);

module.exports = routerFiles;
