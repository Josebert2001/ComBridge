// Shared constants. Changing any value here is a CONTRACT change (see docs/CONTRACT.md).
export const CORE = ["help","no","yes","stop","thank you","toilet","water","hospital","medicine","emergency","fever","nurse","hurt","headache","sick","dizzy","vomit","okay","good morning","how are you"];
export const L = 48;              // frames per model clip
export const POINTS = 75;         // 33 pose + 21 left hand + 21 right hand
export const FRAME_LEN = POINTS * 2; // x,y per point => 150 floats per frame
export const TEACH_N = 5;         // examples recorded per taught word
export const TEACH_SIM = 0.80;    // min cosine similarity for a taught match
export const MIN_CLIP_FRAMES = 8; // fewer frames than this => "couldn't see you"
export const STORAGE_KEY_TAUGHT = 'combridge_taught';
