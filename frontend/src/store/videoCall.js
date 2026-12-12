import { create } from 'zustand';
//состояние текущего аудио/видео звонка
//call: {
//  callId, groupId, groupType, groupName, video,
//  from - инициатор {id,fio},
//  status: 'outgoing' (ждем ответа) | 'incoming' (входящий, ещё не принят) | 'active' (идёт разговор),
//  isInitiator, participants: {userId: {id,fio,state}}
//}
export default create((set) => ({
  call: null,
  //Ключ комнаты повторяется в разных звонках.
  generation:0,
  setCall:(call)=>set(state=>({call,generation:state.generation+1})),
  patchCall: (patch) => set((state) => (
    (state.call===null)?{}:{ call: { ...state.call, ...patch } }
  )),
  clearCall: () => set({ call: null }),
}));
