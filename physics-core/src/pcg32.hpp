#ifndef SKYDECK_PCG32_HPP
#define SKYDECK_PCG32_HPP

#include <cstdint>

namespace skydeck {

struct Pcg32 {
    uint64_t state{0x853c49e6748fea9bULL};
    uint64_t inc{0xda3e39cb94b95bdbULL};

    void seed(uint64_t initstate, uint64_t initseq = 0xda3e39cb94b95bdbULL) {
        state = 0ULL;
        inc = (initseq << 1u) | 1ULL;
        (void)next_u32();
        state += initstate;
        (void)next_u32();
    }

    uint32_t next_u32() {
        const uint64_t oldstate = state;
        state = oldstate * 6364136223846793005ULL + inc;
        const uint32_t xorshifted =
            static_cast<uint32_t>(((oldstate >> 18u) ^ oldstate) >> 27u);
        const uint32_t rot = static_cast<uint32_t>(oldstate >> 59u);
        return (xorshifted >> rot) | (xorshifted << ((32u - rot) & 31u));
    }

    float next_unit_f32() {
        return static_cast<float>(next_u32() >> 8u) * (1.0f / 16777216.0f);
    }

    float next_signed_f32() {
        return next_unit_f32() * 2.0f - 1.0f;
    }
};

}  // namespace skydeck

#endif  // SKYDECK_PCG32_HPP
