export namespace AuthTypes {
    export interface login {
        id: string;
        username: string;
        role: 'user' | 'superroot';
        businessName: string;
        businessType: 'taller' | 'clinica' | 'restaurante';
        expiresAt: number;
    }

    export interface logout {
        message: string;
    }

    export interface register {
        username: string;
        password: string;
        email?: string;
    }
}