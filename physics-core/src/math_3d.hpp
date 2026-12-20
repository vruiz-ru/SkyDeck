#ifndef SKYDECK_MATH_3D_HPP
#define SKYDECK_MATH_3D_HPP

#include <cmath>

namespace skydeck {

inline constexpr float kGravity = 9.80665f;
inline constexpr float kAirDensity = 1.225f;
inline constexpr float kPi = 3.14159265358979323846f;
inline constexpr float kDeg2Rad = kPi / 180.0f;

inline float sanitize_f(float v, float fallback = 0.0f) {
    return std::isfinite(v) ? v : fallback;
}

inline float clamp_f(float v, float lo, float hi) {
    const float s = sanitize_f(v, lo);
    return (s < lo) ? lo : ((s > hi) ? hi : s);
}

struct Vec3 {
    float x{0.0f};
    float y{0.0f};
    float z{0.0f};

    Vec3 operator+(const Vec3& o) const { return {x + o.x, y + o.y, z + o.z}; }
    Vec3 operator-(const Vec3& o) const { return {x - o.x, y - o.y, z - o.z}; }
    Vec3 operator*(float s) const { return {x * s, y * s, z * s}; }
    Vec3& operator+=(const Vec3& o) { x += o.x; y += o.y; z += o.z; return *this; }
    Vec3& operator-=(const Vec3& o) { x -= o.x; y -= o.y; z -= o.z; return *this; }

    float norm_sq() const { return x * x + y * y + z * z; }
    float norm() const { return std::sqrt(norm_sq()); }
    Vec3 sanitized() const { return {sanitize_f(x), sanitize_f(y), sanitize_f(z)}; }
};

inline Vec3 normalize_v(const Vec3& v, Vec3 fb = {0.0f, 1.0f, 0.0f}) {
    const float n = v.norm();
    if (!std::isfinite(n) || n < 1e-6f) { return fb; }
    const float inv = 1.0f / n;
    return {v.x * inv, v.y * inv, v.z * inv};
}

inline float dot(const Vec3& a, const Vec3& b) {
    return a.x * b.x + a.y * b.y + a.z * b.z;
}

inline Vec3 cross(const Vec3& a, const Vec3& b) {
    return {a.y * b.z - a.z * b.y,
            a.z * b.x - a.x * b.z,
            a.x * b.y - a.y * b.x};
}

/* Right-Handed Y-Up unit quaternion stored as (x, y, z, w). */
struct Quat {
    float x{0.0f};
    float y{0.0f};
    float z{0.0f};
    float w{1.0f};

    static Quat identity() { return {0.0f, 0.0f, 0.0f, 1.0f}; }
    Quat conjugate() const { return {-x, -y, -z, w}; }

    Quat normalized() const {
        const float n = std::sqrt(x * x + y * y + z * z + w * w);
        if (!std::isfinite(n) || n < 1e-6f) { return identity(); }
        const float inv = 1.0f / n;
        return {x * inv, y * inv, z * inv, w * inv};
    }

    Quat operator*(const Quat& o) const {
        return {
            w * o.x + x * o.w + y * o.z - z * o.y,
            w * o.y - x * o.z + y * o.w + z * o.x,
            w * o.z + x * o.y - y * o.x + z * o.w,
            w * o.w - x * o.x - y * o.y - z * o.z
        };
    }

    Vec3 rotate(const Vec3& v) const {
        const Vec3 qv{x, y, z};
        const Vec3 t = cross(qv, v) * 2.0f;
        return v + t * w + cross(qv, t);
    }

    Quat integrate_body_rate(const Vec3& omega_body, float dt) const {
        const float wn = omega_body.norm();
        const float ht = 0.5f * wn * dt;
        Quat dq = identity();
        if (wn > 1e-6f && std::isfinite(ht)) {
            const float s = std::sin(ht) / wn;
            dq = {omega_body.x * s, omega_body.y * s, omega_body.z * s, std::cos(ht)};
        } else {
            dq = {0.5f * omega_body.x * dt, 0.5f * omega_body.y * dt,
                  0.5f * omega_body.z * dt, 1.0f};
        }
        return ((*this) * dq).normalized();
    }
};

inline Quat quat_from_basis(const Vec3& bx, const Vec3& by, const Vec3& bz) {
    const float tr = bx.x + by.y + bz.z;
    Quat q = Quat::identity();
    if (tr > 0.0f) {
        const float s = std::sqrt(tr + 1.0f) * 2.0f;
        q = {(by.z - bz.y) / s, (bz.x - bx.z) / s, (bx.y - by.x) / s, 0.25f * s};
    } else if (bx.x > by.y && bx.x > bz.z) {
        const float s = std::sqrt(1.0f + bx.x - by.y - bz.z) * 2.0f;
        q = {0.25f * s, (bx.y + by.x) / s, (bz.x + bx.z) / s, (by.z - bz.y) / s};
    } else if (by.y > bz.z) {
        const float s = std::sqrt(1.0f + by.y - bx.x - bz.z) * 2.0f;
        q = {(bx.y + by.x) / s, 0.25f * s, (by.z + bz.y) / s, (bz.x - bx.z) / s};
    } else {
        const float s = std::sqrt(1.0f + bz.z - bx.x - by.y) * 2.0f;
        q = {(bz.x + bx.z) / s, (by.z + bz.y) / s, 0.25f * s, (bx.y - by.x) / s};
    }
    return q.normalized();
}

inline float yaw_from_quat(const Quat& q) {
    const Vec3 fwd = q.rotate({0.0f, 0.0f, -1.0f});
    return sanitize_f(std::atan2(-fwd.x, -fwd.z), 0.0f);
}

}  // namespace skydeck

#endif  // SKYDECK_MATH_3D_HPP
