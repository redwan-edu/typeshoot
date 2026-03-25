import * as THREE from "three";
import React from "react";
import { useGraph } from "@react-three/fiber";
import { useGLTF, useAnimations } from "@react-three/drei";
import { GLTF, SkeletonUtils } from "three-stdlib";

type ActionName = "Armature|mixamo.com|Layer0";

interface GLTFAction extends THREE.AnimationClip {
  name: ActionName;
}

type GLTFResult = GLTF & {
  nodes: {
    Object_7: THREE.SkinnedMesh;
    Object_9: THREE.SkinnedMesh;
    Object_11: THREE.SkinnedMesh;
    Object_13: THREE.SkinnedMesh;
    Object_15: THREE.SkinnedMesh;
    GLTF_created_0_rootJoint: THREE.Bone;
  };
  materials: {
    deadman: THREE.MeshStandardMaterial;
  };
  animations: GLTFAction[];
};

export function Model(props: React.JSX.IntrinsicElements["group"]) {
  const group = React.useRef<THREE.Group>(null);
  const { scene, animations } = useGLTF("/3D-animation/zombie-transformed.glb");
  const clone = React.useMemo(() => SkeletonUtils.clone(scene), [scene]);
  const { nodes, materials } = useGraph(clone) as unknown as GLTFResult;
  const { actions } = useAnimations(animations, group);

  React.useEffect(() => {
    const action = actions["Armature|mixamo.com|Layer0"];
    if (action) {
      action.reset().fadeIn(0.2).play();
    }
    return () => {
      action?.fadeOut(0.2);
    };
  }, [actions]);

  return (
    <group ref={group} {...props} scale={[5, 5, 5]} dispose={null}>
      <group name="Sketchfab_Scene">
        <primitive object={nodes.GLTF_created_0_rootJoint} />
        <skinnedMesh
          name="Object_7"
          geometry={nodes.Object_7.geometry}
          material={materials.deadman}
          skeleton={nodes.Object_7.skeleton}
          rotation={[Math.PI / 2, 0, 0]}
          scale={0.201}
        />
        <skinnedMesh
          name="Object_9"
          geometry={nodes.Object_9.geometry}
          material={materials.deadman}
          skeleton={nodes.Object_9.skeleton}
          rotation={[Math.PI / 2, 0, 0]}
          scale={0.201}
        />
        <skinnedMesh
          name="Object_11"
          geometry={nodes.Object_11.geometry}
          material={materials.deadman}
          skeleton={nodes.Object_11.skeleton}
          rotation={[Math.PI / 2, 0, 0]}
          scale={0.201}
        />
        <skinnedMesh
          name="Object_13"
          geometry={nodes.Object_13.geometry}
          material={materials.deadman}
          skeleton={nodes.Object_13.skeleton}
          rotation={[Math.PI / 2, 0, 0]}
          scale={0.201}
        />
        <skinnedMesh
          name="Object_15"
          geometry={nodes.Object_15.geometry}
          material={materials.deadman}
          skeleton={nodes.Object_15.skeleton}
          rotation={[Math.PI / 2, 0, 0]}
          scale={0.201}
        />
      </group>
    </group>
  );
}

useGLTF.preload("/3D-animation/zombie-transformed.glb");
