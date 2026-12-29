# Slow-moving facts for the status bar, one per line: temp, bat, gpu, disk.
for h in /sys/class/hwmon/hwmon*; do
  [ "$(cat "$h/name")" = coretemp ] && echo "temp $(cat "$h/temp1_input")"
done
for b in /sys/class/power_supply/BAT*; do
  [ -e "$b/capacity" ] && echo "bat $(cat "$b/capacity") $(cat "$b/status")"
done
# A sleeping graphics card stays asleep: asking it for numbers would wake it and use battery.
for d in /sys/bus/pci/devices/*; do
  [ "$(cat "$d/vendor")" = 0x10de ] || continue
  case "$(cat "$d/class")" in 0x03*) ;; *) continue ;; esac
  if [ "$(cat "$d/power/runtime_status")" = active ]; then
    echo "gpu $(nvidia-smi --query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits | head -1 | tr -d ,)"
  else
    echo "gpu asleep"
  fi
done
echo "disk $(df -kP / | awk 'NR == 2 { print $2, $4 }')"
# macOS has no /proc: processor and memory come from here (KB, like /proc/meminfo), the battery from pmset.
if [ "$(uname)" = Darwin ]; then
  echo "cpu $(ps -A -o %cpu= | awk -v n="$(sysctl -n hw.ncpu)" '{ s += $1 } END { printf "%.0f", s / n }')"
  vm_stat | awk -v total="$(sysctl -n hw.memsize)" -v swap="$(sysctl -n vm.swapusage | awk '{ print $6 }')" '
    /page size of/ { page = $8 } /Pages (free|inactive|speculative|purgeable):/ { free += $NF }
    END { printf "mem %d %d %d\n", total / 1024, free * page / 1024, swap * 1024 }'
  pmset -g batt | awk '/InternalBattery/ { match($0, /[0-9]+%/); print "bat", substr($0, RSTART, RLENGTH - 1), /discharging/ ? "Discharging" : "Charging" }'
fi
