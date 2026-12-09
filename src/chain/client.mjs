import { ConcordiumGRPCNodeClient } from '@concordium/web-sdk/nodejs';
import { credentials } from '@grpc/grpc-js';
import { config } from '../config.mjs';

let client;
export function grpc() {
  client ||= new ConcordiumGRPCNodeClient(config.grpcHost, config.grpcPort, credentials.createSsl());
  return client;
}
export const explorerTx = (hash) => `${config.explorer}/transaction/${hash}`;
export const explorerAccount = (addr) => `${config.explorer}/account/${addr}`;
