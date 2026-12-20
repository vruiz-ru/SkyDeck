# MISRA C:2012 Deviations — SkyDeck Firmware (`firmware/`)

| Rule / Dir | Scope | Rationale | Mitigation |
| --- | --- | --- | --- |
| Dir 4.6 | `hal_nv_posix.c`, `tests/*` | POSIX syscalls (`open`, `read`, `write`, `rename`) and `main()` require standard `int`/`char`. | Fixed-width `stdint.h` types used exclusively in protocol, crypto, and FSM logic. |
| Rule 11.5 | `hal_nv_posix.c` | `skydeck_hal_nv_t` passes an opaque `void* ctx` to keep the HAL backend-agnostic across POSIX and MCU flash. | Context pointer is initialized and bound solely by `skydeck_hal_nv_posix_init()`. |
| Rule 15.5 | `cbor_codec.c`, `state_machine.c`, `hal_nv_posix.c` | Fail-fast early returns for bounds checks, CBOR decoding, HMAC verification, and anti-replay guards. | Reduces nesting depth, eliminates partial-state execution, and keeps control flow auditable. |
| Rule 21.6 / 21.8 | `hal_nv_posix.c`, `tests/*` | Host POSIX persistence (`<fcntl.h>`, `<unistd.h>`, `<stdio.h>`) and test assertions require OS I/O headers. | Core flight/crypto/CBOR modules (`cbor_codec.c`, `crypto_hmac.c`, `state_machine.c`) use zero OS I/O or heap allocation. |
| Rule 21.3 | `firmware/src/*` | **No deviation** — zero dynamic heap allocation enforced across all firmware sources. | Static stack buffers with explicit compile-time bounds (`SKYDECK_MAX_*`). |
