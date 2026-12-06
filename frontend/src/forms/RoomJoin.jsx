import { useEffect } from 'react';
import CustomWaitWindow from '../components/CustomWaitWindow';
import {joinRoomByKey} from './VideoChat';

//вход в личную комнату аудио/видео звонков по ссылке #/room/<ключ> (только для авторизованных):
//сам звонок идёт в окне VideoCallWindow, после запроса возвращаемся к контактам
function RoomJoin(props) {
  const roomKey=props.match?.params?.room_key?.trim();
  useEffect(() => {
    let canceled=false;
    (async ()=>{
      if (roomKey) {
        await joinRoomByKey(roomKey);
      }
      if ((!canceled) && (window.location.hash.startsWith('#/room/'))) {
        window.location.hash='videochatgen';
      }
    })();
    return ()=>{
      canceled=true;
    }
  }, [roomKey]);

  return (
    <CustomWaitWindow obj={{show:true}}/>
  );
}

export default RoomJoin;
