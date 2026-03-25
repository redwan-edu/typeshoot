import * as THREE from "three";
import React from "react";
import { useGLTF } from "@react-three/drei";
import { GLTF } from "three-stdlib";

type GLTFResult = GLTF & {
  nodes: {
    Rifle_Bullet_LowPoly_M_Rifle_Bullet_0: THREE.Mesh;
    Rifle_UnderBarrel_LowPoly_M_Rifle_UnderBarrel_0: THREE.Mesh;
    Rifle_HandGrip_LowPoly_M_Rifle_HandGrip_0: THREE.Mesh;
    Rifle_FrontBarrel_LowPoly_M_Rifle_FrontBarrel_0: THREE.Mesh;
    Rifle_Clip_LowPoly_M_Rifle_Clip_0: THREE.Mesh;
    Rifle_Butt_LowPoly_M_Rifle_Butt_0: THREE.Mesh;
    Rifle_Trigger_LowPoly_M_Rifle_Trigger_0: THREE.Mesh;
    Rifle_Scope_LowPoly_M_Rifle_Scope_0: THREE.Mesh;
    Rifle_UnderPart_LowPoly_M_Rifle_UnderPart_0: THREE.Mesh;
    Rifle_MainBody_LowPoly_M_Rifle_MainBody_0: THREE.Mesh;
    Rifle_SideBody_LowPoly_M_Rifle_SideBody_0: THREE.Mesh;
    Rifle_BackBody_LowPoly_M_Rifle_BackBody_0: THREE.Mesh;
    Rifle_Stock_LowPoly_M_Rifle_Stock_0: THREE.Mesh;
  };
  materials: {
    M_Rifle_Bullet: THREE.MeshStandardMaterial;
    M_Rifle_UnderBarrel: THREE.MeshStandardMaterial;
    M_Rifle_HandGrip: THREE.MeshStandardMaterial;
    M_Rifle_FrontBarrel: THREE.MeshStandardMaterial;
    M_Rifle_Clip: THREE.MeshStandardMaterial;
    M_Rifle_Butt: THREE.MeshStandardMaterial;
    M_Rifle_Trigger: THREE.MeshStandardMaterial;
    M_Rifle_Scope: THREE.MeshStandardMaterial;
    M_Rifle_UnderPart: THREE.MeshStandardMaterial;
    M_Rifle_MainBody: THREE.MeshStandardMaterial;
    M_Rifle_SideBody: THREE.MeshStandardMaterial;
    M_Rifle_BackBody: THREE.MeshStandardMaterial;
    M_Rifle_Stock: THREE.MeshStandardMaterial;
  };
  animations: THREE.AnimationClip[];
};

export function Model(props: React.JSX.IntrinsicElements["group"]) {
  const { nodes, materials } = useGLTF(
    "/3D-animation/sci-fi_assault_riffle-transformed.glb",
  ) as unknown as GLTFResult;
  return (
    <group {...props} dispose={null}>
      <mesh
        geometry={nodes.Rifle_Bullet_LowPoly_M_Rifle_Bullet_0.geometry}
        material={materials.M_Rifle_Bullet}
        scale={100}
      />
      <mesh
        geometry={
          nodes.Rifle_UnderBarrel_LowPoly_M_Rifle_UnderBarrel_0.geometry
        }
        material={materials.M_Rifle_UnderBarrel}
        scale={100}
      />
      <mesh
        geometry={nodes.Rifle_HandGrip_LowPoly_M_Rifle_HandGrip_0.geometry}
        material={materials.M_Rifle_HandGrip}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={100}
      />
      <mesh
        geometry={
          nodes.Rifle_FrontBarrel_LowPoly_M_Rifle_FrontBarrel_0.geometry
        }
        material={materials.M_Rifle_FrontBarrel}
        scale={100}
      />
      <mesh
        geometry={nodes.Rifle_Clip_LowPoly_M_Rifle_Clip_0.geometry}
        material={materials.M_Rifle_Clip}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={100}
      />
      <mesh
        geometry={nodes.Rifle_Butt_LowPoly_M_Rifle_Butt_0.geometry}
        material={materials.M_Rifle_Butt}
        scale={100}
      />
      <mesh
        geometry={nodes.Rifle_Trigger_LowPoly_M_Rifle_Trigger_0.geometry}
        material={materials.M_Rifle_Trigger}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={100}
      />
      <mesh
        geometry={nodes.Rifle_Scope_LowPoly_M_Rifle_Scope_0.geometry}
        material={materials.M_Rifle_Scope}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={100}
      />
      <mesh
        geometry={nodes.Rifle_UnderPart_LowPoly_M_Rifle_UnderPart_0.geometry}
        material={materials.M_Rifle_UnderPart}
        scale={100}
      />
      <mesh
        geometry={nodes.Rifle_MainBody_LowPoly_M_Rifle_MainBody_0.geometry}
        material={materials.M_Rifle_MainBody}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={100}
      />
      <mesh
        geometry={nodes.Rifle_SideBody_LowPoly_M_Rifle_SideBody_0.geometry}
        material={materials.M_Rifle_SideBody}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={100}
      />
      <mesh
        geometry={nodes.Rifle_BackBody_LowPoly_M_Rifle_BackBody_0.geometry}
        material={materials.M_Rifle_BackBody}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={100}
      />
      <mesh
        geometry={nodes.Rifle_Stock_LowPoly_M_Rifle_Stock_0.geometry}
        material={materials.M_Rifle_Stock}
        rotation={[-Math.PI / 2, 0, 0]}
        scale={100}
      />
    </group>
  );
}

useGLTF.preload("/3D-animation/sci-fi_assault_riffle-transformed.glb");
