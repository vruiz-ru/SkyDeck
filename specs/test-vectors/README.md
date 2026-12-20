# SkyDeck Test Vectors (`specs/test-vectors/`)

Vectores binarios compartidos entre C11 (`firmware/`), C++20 (`physics-core/`) y TypeScript (`services/`). Todos los valores multibyte usan orden **little-endian** (IEEE-754 float32 y enteros sin signo).

## `sim_control_input_24b.bin` (24 bytes)
Corresponde exactamente a `SimControlInput` (`physics-core/include/sim_core_api.h`):

| Offset | Tipo | Campo | Valor de referencia |
| --- | --- | --- | --- |
| `0..3` | `float32` | `throttle` | `0.5f` |
| `4..7` | `float32` | `yaw` | `-0.25f` |
| `8..11` | `float32` | `pitch` | `0.75f` |
| `12..15` | `float32` | `roll` | `-0.5f` |
| `16..19` | `float32` | `gimbal_pitch` | `0.125f` |
| `20..21` | `uint16` | `switches` | `0x0001` (`SIM_SW_ARM`) |
| `22..23` | `uint16` | `reserved` | `0x0000` |

## `osd_frame_40b.bin` (40 bytes)
Trama compacta del canal WebRTC DataChannel `osd` (unordered, 40 bytes exactos):

| Offset | Tipo | Campo | Valor de referencia |
| --- | --- | --- | --- |
| `0..3` | `uint32` | `seq` | `1` |
| `4..11` | `uint64` | `timestamp_ms` | `1700000000000` |
| `12..23` | `float32[3]` | `pos` (`x, y, z`) | `[1.0f, 2.5f, -3.0f]` |
| `24..31` | `float32[2]` | `vel_horiz, alt_agl` | `[4.0f, 2.5f]` |
| `32..35` | `float32` | `battery_volts` | `15.2f` |
| `36` | `uint8` | `battery_pct` | `85` |
| `37` | `uint8` | `fsm_state` | `2` (`SIM_FSM_ACTIVE`) |
| `38` | `uint8` | `flight_mode` | `1` (`SIM_MODE_DJI_NORMAL`) |
| `39` | `uint8` | `link_quality` | `98` |
