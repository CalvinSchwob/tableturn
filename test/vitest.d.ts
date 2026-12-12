import 'vitest';

declare module 'vitest' {
  interface ProvidedContext {
    mysqlUrl: string;
  }
}
