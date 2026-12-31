from grader import evaluate
cases=[
('Blood','pub fn weight(a: u64, b: u64) -> u64 { a+b }','pub fn solve(xs: [u64], ys: [u64]) -> u64 { loop (i: u64 = 0, s: u64 = 0) { if i >= xs.len() { break s }\n continue(i+1,s+weight(xs[i],ys[i])) } }'),
('Rust','pub fn weight(a:i64,b:i64)->i64 {a+b}','use crate::weights::weight; pub fn solve(rows:&[(i64,i64)])->i64 { rows.iter().map(|&(a,b)|weight(a,b)).sum() }'),
('Python','def weight(a,b):return a+b','from weights import weight\ndef solve(rows):return sum(weight(*r) for r in rows)'),
('JavaScript','module.exports=(a,b)=>a+b','const weight=require("./weights");module.exports=rows=>rows.reduce((s,r)=>s+weight(...r),0)'),
('TypeScript','export function weight(a:number,b:number):number{return a+b}','import {weight} from "./weights.ts";export function solve(rows:number[][]):number{return rows.reduce((s,r)=>s+weight(r[0],r[1]),0)}'),
('Mixed','CREATE VIEW scored AS SELECT id,a+b AS v FROM raw','def solve(values):return sum(values)')]
for l,f,s in cases:
 for expected in [5,6]:
  a=evaluate(l,f,s,[[[],[],0],[[[2,3]],[5],expected]])
  print(l,a[0],flush=True)
  assert a[0]==('pass' if expected==5 else 'tests'),a
