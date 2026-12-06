'use strict';
const database = require('./services/database.js'),
      query = require('./db_apis/query.js'),
      randomBytes=require('crypto').randomBytes;

try {
    console.log('Initializing database module');
    database.initialize().then(async (res)=>{
        if (res) {
            query.find0({
                sql:`SELECT user_id 
                    FROM rep_users
                    Where hash is null`
            }).then(async (usersDB)=>{
                for (const el of usersDB) {
                    const hash=randomBytes(64).toString('hex');
                    await query.find0({
                        sql:`Update rep_users
                                Set hash='${hash}'
                            Where user_id=${el.user_id}`
                    })
                }
            });
        }
        else {
            process.exit(1);
        }
    })
  } catch (err) {
    console.error(err);
    process.exit(1); // Non-zero failure code
  }      