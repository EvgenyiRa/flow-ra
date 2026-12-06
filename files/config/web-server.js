//время жизни файлов, загруженных пользователями в чаты (через backend_l1), сут.: USER_FILES_TTL_DAYS
//(можно дробное; 0 - не удалять), по умолчанию 30 (см. services/cleanupUserFiles.js)
const userFilesTtlDays=parseFloat(process.env.USER_FILES_TTL_DAYS);

module.exports = {
  port: process.env.HTTP_PORT || 3778,
  host: process.env.HTTP_BIND_IP || '127.0.0.1',
  https:false,
  path_files_server:process.env.PATH_FILES_SERVER||'/home/ra/Документы/видеочат/files',
  user_files_ttl_days:((Number.isFinite(userFilesTtlDays)) && (userFilesTtlDays>=0))?userFilesTtlDays:30
};
