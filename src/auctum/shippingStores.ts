import { makeSealedStore } from "./sealedStore";
import type { SealedAttest } from "./paymentAttest";
import type { SealedContainer } from "./containerStuff";

export type AttestLineForm = { farmerRef: string; kg: string; paidToFarmer: string; shareToFarmer: string; shareToCollector: string; receiptRef: string };
export type AttestForm = { lotId: string; attestedBy: string; cupScore: string; verified: boolean; lines: AttestLineForm[] };

export const blankLine = (): AttestLineForm => ({ farmerRef: "", kg: "", paidToFarmer: "", shareToFarmer: "0", shareToCollector: "0", receiptRef: "" });
export const emptyAttest = (attestedBy = ""): AttestForm => ({ lotId: "", attestedBy, cupScore: "", verified: true, lines: [blankLine()] });

export type ContainerLotForm = { lotId: string; bags: string; netKgPerBag: string };
export type ContainerForm = {
  containerNo: string;
  sealNo: string;
  stuffedBy: string;
  euShipment: boolean;
  lots: ContainerLotForm[];
  bagTareKg: string;
  scaleKg: string;
};
export const emptyContainer = (stuffedBy = ""): ContainerForm => ({
  containerNo: "",
  sealNo: "",
  stuffedBy,
  euShipment: true,
  lots: [],
  bagTareKg: "0.5",
  scaleKg: "",
});

/** Proposed: allowed difference between scale and lots, until the importer sets it. */
export const CONTAINER_TOLERANCE_PCT = 0.5;

export const usePayments = makeSealedStore<AttestForm, SealedAttest>("payment-attest", () => emptyAttest());
export const useContainers = makeSealedStore<ContainerForm, SealedContainer>("container-stuff", () => emptyContainer());
