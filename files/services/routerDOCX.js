const express = require('express');
const routerDOCX = new express.Router();
const docxGet = require('../controllers/docxGet.js');
const docxSet = require('../controllers/docxSet.js');
const docxDown = require('../controllers/docxDown.js');

routerDOCX.route('/get')
  .post(docxGet.post);

routerDOCX.route('/set')
  .post(docxSet.post);

routerDOCX.route('/down')
  .post(docxDown.post);

module.exports = routerDOCX;
