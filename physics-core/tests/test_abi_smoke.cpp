#include "sim_core_api.h"

#include <cmath>
#include <cstdint>
#include <cstring>
#include <fstream>
#include <iostream>
#include <string>

static bool approx_eq(float a, float b) {
    return std::fabs(a - b) < 1e-6f;
}

int main() {
    if (sim_get_abi_version() != 1u) {
        std::cerr << "FAIL: sim_get_abi_version() != 1\n";
        return 1;
    }

    static_assert(sizeof(SimControlInput) == 24, "SimControlInput size mismatch");
    static_assert(sizeof(SimRenderState) == 88, "SimRenderState size mismatch");

    const std::string vec_path =
        std::string(SKYDECK_SOURCE_DIR) + "/specs/test-vectors/sim_control_input_24b.bin";
    std::ifstream in(vec_path, std::ios::binary);
    if (!in) {
        std::cerr << "FAIL: cannot open " << vec_path << "\n";
        return 1;
    }

    uint8_t buf[sizeof(SimControlInput)] = {};
    in.read(reinterpret_cast<char*>(buf), sizeof(buf));
    if (in.gcount() != 24) {
        std::cerr << "FAIL: expected 24 bytes, read " << in.gcount() << "\n";
        return 1;
    }

    SimControlInput ctrl{};
    std::memcpy(&ctrl, buf, sizeof(ctrl));

    if (!approx_eq(ctrl.throttle, 0.5f) ||
        !approx_eq(ctrl.yaw, -0.25f) ||
        !approx_eq(ctrl.pitch, 0.75f) ||
        !approx_eq(ctrl.roll, -0.5f) ||
        !approx_eq(ctrl.gimbal_pitch, 0.125f) ||
        ctrl.switches != SIM_SW_ARM ||
        ctrl.reserved != 0u) {
        std::cerr << "FAIL: SimControlInput vector fields mismatch\n";
        return 1;
    }

    const int32_t fault_rc = sim_inject_fault(nullptr, SIM_FAULT_GPS_LOSS);
#if !defined(SKYDECK_TARGET_SIM) || (SKYDECK_TARGET_SIM == 0)
    if (fault_rc != -8) {
        std::cerr << "FAIL: expected -8 when SKYDECK_TARGET_SIM == 0\n";
        return 1;
    }
#else
    if (fault_rc != 0) {
        std::cerr << "FAIL: expected 0 when SKYDECK_TARGET_SIM == 1\n";
        return 1;
    }
#endif

    return 0;
}
