import { ConcordiumGRPCNodeClient } from '@concordium/web-sdk/nodejs';
import { credentials } from '@grpc/grpc-js';
import { config } from '../config.mjs';

let client;
export function grpc() {
  client ||= new ConcordiumGRPCNodeClient(config.grpcHost, config.grpcPort, credentials.createSsl());
  return client;
}
