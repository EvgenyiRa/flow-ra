const deleteFolderRecursive=require('../services/common.js').deleteFolderRecursive,
      resolveInStorage=require('../services/common.js').resolveInStorage;

async function post(req, res, next) {
      //console.log('req.body',req.body);
    try {
      //каталог - только внутри хранилища, не само хранилище (см. resolveInStorage)
      const pathDir=resolveInStorage(req.body?.path);
      if (pathDir===null) {
        return res.status(400).end();
      }
      deleteFolderRecursive(pathDir);
      return res.status(200).json({ result:'ok' });
  } catch (err) {
    console.log(`Error dirDel`,err);
    return res.status(400).end();
  }

}

module.exports.post = post;
