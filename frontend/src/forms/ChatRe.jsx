import { useEffect } from 'react';
import CustomWaitWindow from '../components/CustomWaitWindow';

import {api} from '../ws.js';

function ChatRe(props) {    
  useEffect(() => {
    var sysname=props.match?.params?.group_sysname?.trim();
    if ((typeof sysname==='string') && (sysname.length>0)) {
      api.chat.getGroupIdBySysname(sysname).then((res)=>{
        if ((Array.isArray(res)) && (res.length===1)) {
          localStorage.setItem('isLink',JSON.stringify({id:res[0].id,sysname,type:res[0].type}));
          window.location.hash=`chat/${res[0].id}`;
        }
        else {
          window.location.hash=`videochatgen`;
        }
      })  
    }
    else {
      window.location.hash=`videochatgen`;
    }
  }, [props.match?.params?.group_sysname]); // ← зависимость!
    
  return (
    <CustomWaitWindow obj={{show:true}}/>
  );  
}

export default ChatRe;
