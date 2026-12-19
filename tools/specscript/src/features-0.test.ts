// Шард 0 из 5 набора features.suite.ts — тесты с Postgres, по одному: npm test запускает шарды параллельно.
// Один тест: node --test --test-name-pattern '…' src/features-*.test.ts (или src/features.suite.ts целиком).
process.env.SPEC_TEST_SHARDS = '5';
process.env.SPEC_TEST_SHARD = '0';
await import('./features.suite.ts');
