# Те же значения используются для расчёта --cpus и передаются приложению.
def worker_count:
  (try tonumber catch null)
  | if . != null and . >= 1 and . <= 9007199254740991 and . == floor then . else 2 end;

if $project == "postgres" then
  ((.postgres.cpus // 4)
    | if type == "number" and . > 0 then .
      else error("postgres.cpus должен быть положительным числом") end) as $cpus
  | ((.postgres.memoryMb // 6000)
    | if type == "number" and . >= 512 and . <= 1048576 and . == floor then .
      else error("postgres.memoryMb должен быть целым числом от 512 до 1048576") end) as $memoryMb
  | ((.postgres.workMemMb // 32)
    | if type == "number" and . >= 1 and . <= 65536 and . == floor then .
      else error("postgres.workMemMb должен быть целым числом от 1 до 65536") end) as $workMemMb
  | {cpus: $cpus, memoryMb: $memoryMb, workMemMb: $workMemMb}
elif $project == "backend_l1" then
  {
    FILES_CLUSTER_COUNT: (.env.FILES_CLUSTER_COUNT | worker_count),
    RTC_WORKERS: (.env.RTC_WORKERS | worker_count)
  }
  | {workers: ., cpus: (.FILES_CLUSTER_COUNT + .RTC_WORKERS + 1)}
elif $project == "backend_l2" then
  {EXPORT_WORKERS: ([(.env.EXPORT_WORKERS | worker_count), 8] | min)}
  | {workers: ., cpus: (.EXPORT_WORKERS + 1)}
elif $project == "files" then
  {CLUSTER_COUNT: (.env.CLUSTER_COUNT | worker_count)}
  | {workers: ., cpus: .CLUSTER_COUNT}
else
  {workers: {}, cpus: 4}
end
