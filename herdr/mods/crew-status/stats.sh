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
