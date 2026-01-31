import { execSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

const STRATEGIES = ['PESSIMISTIC', 'OPTIMISTIC', 'CTE', 'REDIS'];
const OUTPUT_FILE = path.join(__dirname, '../benchmark_results.json');

async function runBenchmarks() {
    console.log('🚀 Starting Full Strategy Benchmark...');
    
    // Reset output file
    if (fs.existsSync(OUTPUT_FILE)) {
        fs.unlinkSync(OUTPUT_FILE);
    }
    fs.writeFileSync(OUTPUT_FILE, JSON.stringify([]));

    for (const strategy of STRATEGIES) {
        console.log(`\n-----------------------------------------`);
        console.log(`🔥 Testing Strategy: ${strategy}`);
        console.log(`-----------------------------------------`);

        try {
            // We run each load test in a separate process to ensure a clean state
            execSync(`npx tsx scripts/load-test.ts`, {
                env: {
                    ...process.env,
                    RESERVATION_STRATEGY: strategy,
                    BENCHMARK_OUTPUT: OUTPUT_FILE
                },
                stdio: 'inherit'
            });
        } catch (err) {
            console.error(`❌ Strategy ${strategy} failed:`, err);
        }
    }

    // Final Summary
    console.log(`\n\n=========================================`);
    console.log(`📊 FINAL BENCHMARK SUMMARY`);
    console.log(`=========================================`);

    const results = JSON.parse(fs.readFileSync(OUTPUT_FILE, 'utf8'));
    
    if (results.length === 0) {
        console.log('No results collected.');
        return;
    }

    const tableData = results.map((r: any) => ({
        'Strategy': r.strategy,
        'Req/Sec': r.rps.toFixed(2),
        'Avg Latency (ms)': r.latencyAvg.toFixed(2),
        'p99 Latency (ms)': r.latencyP99,
        'Total Requests': r.totalRequests,
        'Errors': r.errors
    }));

    console.table(tableData);
    
    console.log('\n💡 Tip: REDIS strategy uses Request Batching, making it the most performant for high-concurrency.');
}

runBenchmarks().catch(console.error);
