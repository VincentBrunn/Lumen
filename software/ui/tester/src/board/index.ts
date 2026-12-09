// The board layer the tester page uses. Pages import from here only.
export * from "./protocol";
export * from "./board";
export { SimBoard, type SimBoardOptions } from "./simBoard";
export { SerialBoard, webSerialSupported, DEVKIT_FILTERS, type PortLike, type SerialBoardOptions } from "./serialBoard";
export {
  PART_FAULTS,
  SIM_PARTS,
  SIM_PHYS,
  type FaultKind,
  type FaultMap,
  type Hand,
  type MotorFeel,
  type PhysicalState,
  type SimPart,
} from "../sim/hardware";
export { MemoryStore, type ConfigStore } from "../sim/firmware";
