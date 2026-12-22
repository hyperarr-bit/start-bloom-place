/**
 * Os tipos do motor de crochê (index.js). O index.js e o catalogo.js são gerados fora daqui: não editar aqui, e manter
 * este arquivo ao copiar uma versão nova. A forma de cada função é a do contrato (../contrato.ts).
 */
import type { MotorDaPrateleira } from "../contrato";

type Motor = Required<Omit<MotorDaPrateleira, "configurar">> & {
  /** base = pasta dos objetos, terminada em "/"; fontes = uma função que espera por elas, ou a pasta delas */
  configurar(o: { base?: string; fontes?: string | (() => Promise<unknown>); ondeFazer?: string | null }): void;
};

export declare const CONTRATO: number;
export declare const VERSAO: number;
export declare const MAX_DESEJOS: number;
export declare const configurar: Motor["configurar"];
export declare const desejos: Motor["desejos"];
export declare const sortear: Motor["sortear"];
export declare const roteiro: Motor["roteiro"];
export declare const textos: Motor["textos"];
export declare const preparar: Motor["preparar"];
export declare const desenhar: Motor["desenhar"];
export declare const assentou: Motor["assentou"];
export declare const batidas: Motor["batidas"];
export declare const filme: Motor["filme"];
export declare const motor: Motor;
export default motor;
