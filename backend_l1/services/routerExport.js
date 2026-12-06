//маршруты процесса export (index.js, порт configs.webServerExportPort): выгрузки из l2 в скачивание браузера
const exportFile=require('../controllers/exportFile.js');

const routerExport=(req,res)=>{
  if (req.controller==='push') {
    //поток файла от l2 (только напрямую из внутренней сети)
    exportFile.push(req,res);
  }
  else if (req.controller==='get') {
    //скачивание браузером по разовой ссылке
    exportFile.get(req,res);
  }
  else {
    res.statusCode=404;
    res.end();
  }
}

module.exports=routerExport;
