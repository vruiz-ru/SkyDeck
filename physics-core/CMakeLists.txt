set(SKYDECK_PHYSICS_SOURCES
  src/rigid_body.cpp
  src/sim_core.cpp
  src/sdbox_codec.cpp
)

add_library(skydeck_physics_core STATIC ${SKYDECK_PHYSICS_SOURCES})

target_include_directories(skydeck_physics_core PUBLIC
  ${CMAKE_CURRENT_SOURCE_DIR}/include
)

target_link_libraries(skydeck_physics_core PUBLIC
  skydeck_firmware
)

if(CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
  target_compile_options(skydeck_physics_core PRIVATE
    -ffp-contract=off -Wall -Wextra -Werror
  )
endif()

if(EMSCRIPTEN)
  add_executable(skydeck_physics_wasm ${SKYDECK_PHYSICS_SOURCES})
  target_include_directories(skydeck_physics_wasm PRIVATE
    ${CMAKE_CURRENT_SOURCE_DIR}/include
  )
  target_link_libraries(skydeck_physics_wasm PRIVATE skydeck_firmware)
  target_compile_options(skydeck_physics_wasm PRIVATE -ffp-contract=off)
  target_link_options(skydeck_physics_wasm PRIVATE
    "SHELL:-sMODULARIZE=1"
    "SHELL:-sEXPORT_ES6=1"
    "SHELL:-sALLOW_MEMORY_GROWTH=1"
    "SHELL:-sEXPORTED_FUNCTIONS=['_sim_get_abi_version','_sim_create','_sim_destroy','_sim_reset','_sim_step','_sim_resolve_contact','_sim_notify_collision','_sim_set_environment','_sim_inject_fault','_sim_heartbeat','_sim_apply_signed_cbor','_sim_get_render_state','_sim_encode_telemetry_cbor','_malloc','_free']"
    "SHELL:-sEXPORTED_RUNTIME_METHODS=['ccall','cwrap','HEAPU8','HEAPF32']"
  )
endif()

if(SKYDECK_BUILD_TESTS AND NOT CMAKE_CXX_FLAGS MATCHES "fsanitize=fuzzer")
  add_executable(test_abi_smoke tests/test_abi_smoke.cpp)
  target_link_libraries(test_abi_smoke PRIVATE skydeck_physics_core)
  target_compile_definitions(test_abi_smoke PRIVATE
    SKYDECK_SOURCE_DIR="${CMAKE_SOURCE_DIR}"
  )
  add_test(NAME physics_abi_smoke COMMAND test_abi_smoke)

  add_executable(test_physics tests/test_physics.cpp)
  target_link_libraries(test_physics PRIVATE skydeck_physics_core)
  target_compile_definitions(test_physics PRIVATE
    SKYDECK_SOURCE_DIR="${CMAKE_SOURCE_DIR}"
  )
  if(CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
    target_compile_options(test_physics PRIVATE -ffp-contract=off -Wall -Wextra -Werror)
  endif()
  add_test(NAME physics_unit_suite COMMAND test_physics)

  add_executable(test_golden_flights tests/test_golden_flights.cpp)
  target_link_libraries(test_golden_flights PRIVATE skydeck_physics_core)
  target_compile_definitions(test_golden_flights PRIVATE
    SKYDECK_SOURCE_DIR="${CMAKE_SOURCE_DIR}"
  )
  if(CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
    target_compile_options(test_golden_flights PRIVATE -ffp-contract=off -Wall -Wextra -Werror)
  endif()
  add_test(NAME physics_golden_flights COMMAND test_golden_flights)

  add_dependencies(test_abi_smoke test_physics test_golden_flights)
endif()
