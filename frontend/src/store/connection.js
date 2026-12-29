import { create } from 'zustand';

//Состояние сетевого соединения приложения:
// 'connected'  - WebSocket открыт и авторизован (либо форма входа в сети)
// 'connecting' - выполняется подключение / переподключение
// 'offline'    - нет сети или соединение потеряно
//reconnectSeq увеличивается при каждом успешном восстановлении соединения (триггер автосинхронизации)
const useConnectionStore=create((set)=>({
  status:((typeof navigator!=='undefined') && (navigator.onLine===false))?'offline':'connected',
  reconnectSeq:0,
  setStatus:(status)=>set((prev)=>((prev.status===status)?prev:{status})),
  markReconnected:()=>set((prev)=>({status:'connected',reconnectSeq:prev.reconnectSeq+1}))
}));

export default useConnectionStore;
