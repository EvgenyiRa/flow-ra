const express = require('express');
const routerDir = new express.Router();
const dirRead = require('../controllers/dirRead.js');
const dirAdd = require('../controllers/dirAdd.js');
const dirDown = require('../controllers/dirDown.js');
const dirDel = require('../controllers/dirDel.js');

routerDir.route('/read')
  .post(dirRead.post);

routerDir.route('/add')
  .post(dirAdd.post);

routerDir.route('/down')
  .post(dirDown.post);

routerDir.route('/del')
  .post(dirDel.post);     

module.exports = routerDir;
