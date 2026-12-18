export type State='INITIATED'|'FUNDS_HELD'|'SENT_TO_BILLER'|'COMPLETED'|'REJECTED'|'FAILED'|'UNKNOWN'|'REFUNDED';
const transitions: Record<State,readonly State[]> = {
  INITIATED:['FUNDS_HELD','REJECTED'], FUNDS_HELD:['SENT_TO_BILLER'],
  SENT_TO_BILLER:['COMPLETED','FAILED','UNKNOWN'], UNKNOWN:['COMPLETED','FAILED'],
  FAILED:['REFUNDED'], COMPLETED:[], REJECTED:[], REFUNDED:[],
};
export function canMove(from:State,to:State){ return transitions[from].includes(to); }
export function move(from:State,to:State) {
  if (!canMove(from,to)) throw new Error('Invalid payment transition '+from+' -> '+to);
  return to;
}
